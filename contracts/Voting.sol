// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {MerkleProof} from "@openzeppelin/contracts/utils/cryptography/MerkleProof.sol";

/// @title Commit-reveal voting for a single election
/// @notice One deployment = one election. Votes stay hidden as hashes during
///         the Commit phase and are counted when voters reveal them.
contract Voting {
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

    bytes32 public immutable merkleRoot;
    mapping(address => Ballot) public ballots;

    uint256 public immutable voterCount;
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
    error EmptyVoterList();

    modifier onlyAdmin() {
        if (msg.sender != admin) revert NotAdmin();
        _;
    }

    modifier inPhase(Phase expected) {
        if (phase != expected) revert WrongPhase(expected, phase);
        _;
    }

    /// @param candidateNames fixed list of candidates (at least two)
    /// @param root Merkle root of the voter whitelist
    /// @param numVoters number of addresses in the published voter list
    constructor(string[] memory candidateNames, bytes32 root, uint256 numVoters) {
        if (candidateNames.length < 2) revert NeedTwoCandidates();
        if (root == bytes32(0) || numVoters == 0) revert EmptyVoterList();

        admin = msg.sender;
        merkleRoot = root;
        voterCount = numVoters;

        for (uint256 i = 0; i < candidateNames.length; i++) {
            candidates.push(candidateNames[i]);
            voteCounts.push(0);
        }

        emit PhaseChanged(Phase.Commit);
    }

    // ------------------------------------------------------------------
    // Voter operations
    // ------------------------------------------------------------------

    /// @notice Store a hidden vote: keccak256(abi.encodePacked(candidate, secret, msg.sender))
    function commitVote(bytes32 commitment, bytes32[] calldata proof) external inPhase(Phase.Commit) {
        if (!_isVoter(msg.sender, proof)) revert NotRegistered();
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

    /// @notice True if the proof shows the address is on the voter whitelist.
    function isVoter(address account, bytes32[] calldata proof) external view returns (bool) {
        return _isVoter(account, proof);
    }

    /// @dev Leaf format of OpenZeppelin StandardMerkleTree for type ["address"]:
    ///      double-hashed to prevent second-preimage attacks.
    function _isVoter(address account, bytes32[] calldata proof) private view returns (bool) {
        bytes32 leaf = keccak256(bytes.concat(keccak256(abi.encode(account))));
        return MerkleProof.verifyCalldata(proof, merkleRoot, leaf);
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
