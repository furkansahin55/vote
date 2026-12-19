import { StandardMerkleTree } from "@openzeppelin/merkle-tree";
import { getAddress, ZeroAddress } from "ethers";

export function buildVoterTree(addresses) {
  if (!addresses?.length) throw new Error("Voter list is empty");

  const list = [];
  const seen = new Set();
  for (const raw of addresses) {
    const a = getAddress(raw);
    if (a === ZeroAddress) throw new Error(`Invalid voter address: ${a}`);
    const key = a.toLowerCase();
    if (seen.has(key)) throw new Error(`Duplicate voter address: ${a}`);
    seen.add(key);
    list.push(a);
  }

  return StandardMerkleTree.of(
    list.map((a) => [a]),
    ["address"],
  );
}

export function proofFor(tree, address) {
  const needle = address.toLowerCase();
  for (const [i, value] of tree.entries()) {
    if (value[0].toLowerCase() === needle) return tree.getProof(i);
  }
  return [];
}
