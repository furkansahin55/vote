// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

/// @title Commit-reveal voting for a single election
/// @notice One deployment = one election. Votes stay hidden as hashes during
///         the Commit phase and are counted when voters reveal them.
/// @dev M3 mapping-based whitelist, kept only for gas comparison.
contract VotingMapping {
    enum Phase {
        Commit,
        Reveal,
        Finished
    }

    struct Ballot {
        bytes32 commitment; // zero means "has not committed"
        bool revealed;
    }

    address public immutable admin;
    Phase public phase;

    string[] private candidates;
    uint256[] private voteCounts;

    mapping(address => bool) private voters;
    mapping(address => Ballot) public ballots;

    uint256 public voterCount;
    uint256 public totalCommits;
    uint256 public totalReveals;

    event VoteCommitted(address indexed voter, bytes32 commitment);
    event VoteRevealed(address indexed voter, uint256 indexed candidate, bytes32 secret);
    event PhaseChanged(Phase newPhase);

    error NotAdmin();
    error WrongPhase(Phase expected, Phase actual);
    error NotRegistered();
    error AlreadyCommitted();
    error EmptyCommitment();
    error NoCommitment();
    error AlreadyRevealed();
    error InvalidCandidate();
    error CommitmentMismatch();
    error ResultsHidden();
    error NeedTwoCandidates();
    error InvalidVoter(address voter);

    modifier onlyAdmin() {
        if (msg.sender != admin) revert NotAdmin();
        _;
    }

    modifier inPhase(Phase expected) {
        if (phase != expected) revert WrongPhase(expected, phase);
        _;
    }

    /// @param candidateNames fixed list of candidates (at least two)
    /// @param voterList whitelist of addresses allowed to vote (no duplicates)
    constructor(string[] memory candidateNames, address[] memory voterList) {
        if (candidateNames.length < 2) revert NeedTwoCandidates();

        admin = msg.sender;

        for (uint256 i = 0; i < candidateNames.length; i++) {
            candidates.push(candidateNames[i]);
            voteCounts.push(0);
        }

        for (uint256 i = 0; i < voterList.length; i++) {
            address v = voterList[i];
            if (v == address(0) || voters[v]) revert InvalidVoter(v);
            voters[v] = true;
        }
        voterCount = voterList.length;

        emit PhaseChanged(Phase.Commit);
    }

    // ------------------------------------------------------------------
    // Voter operations
    // ------------------------------------------------------------------

    /// @notice Store a hidden vote: keccak256(abi.encodePacked(candidate, secret, msg.sender))
    function commitVote(bytes32 commitment) external inPhase(Phase.Commit) {
        if (!voters[msg.sender]) revert NotRegistered();
        if (commitment == bytes32(0)) revert EmptyCommitment();

        Ballot storage ballot = ballots[msg.sender];
        if (ballot.commitment != bytes32(0)) revert AlreadyCommitted();

        ballot.commitment = commitment;
        totalCommits++;

        emit VoteCommitted(msg.sender, commitment);
    }

    /// @notice Open the sealed vote. Counted only if it matches the stored commitment.
    function revealVote(uint256 candidate, bytes32 secret) external inPhase(Phase.Reveal) {
        Ballot storage ballot = ballots[msg.sender];
        if (ballot.commitment == bytes32(0)) revert NoCommitment();
        if (ballot.revealed) revert AlreadyRevealed();
        if (candidate >= candidates.length) revert InvalidCandidate();
        if (computeCommitment(candidate, secret, msg.sender) != ballot.commitment) {
            revert CommitmentMismatch();
        }

        ballot.revealed = true;
        voteCounts[candidate]++;
        totalReveals++;

        emit VoteRevealed(msg.sender, candidate, secret);
    }

    // ------------------------------------------------------------------
    // Admin operations
    // ------------------------------------------------------------------

    function startReveal() external onlyAdmin inPhase(Phase.Commit) {
        phase = Phase.Reveal;
        emit PhaseChanged(Phase.Reveal);
    }

    function finish() external onlyAdmin inPhase(Phase.Reveal) {
        phase = Phase.Finished;
        emit PhaseChanged(Phase.Finished);
    }

    // ------------------------------------------------------------------
    // Views
    // ------------------------------------------------------------------

    /// @notice Same hash the web page computes before committing.
    function computeCommitment(uint256 candidate, bytes32 secret, address voter)
        public
        pure
        returns (bytes32)
    {
        return keccak256(abi.encodePacked(candidate, secret, voter));
    }

    /// @notice True if the address is on the voter whitelist.
    function isVoter(address account) external view returns (bool) {
        return voters[account];
    }

    function getCandidates() external view returns (string[] memory) {
        return candidates;
    }

    /// @notice Vote counts per candidate. Not available during the Commit phase.
    function getResults() external view returns (uint256[] memory) {
        if (phase == Phase.Commit) revert ResultsHidden();
        return voteCounts;
    }
}
