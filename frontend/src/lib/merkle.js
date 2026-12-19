import { StandardMerkleTree } from "@openzeppelin/merkle-tree";
import { deployment } from "./chain.js";

export const voterTree = deployment.voterTree
  ? StandardMerkleTree.load(deployment.voterTree)
  : null;

export function proofFor(address) {
  if (!voterTree) return [];
  const needle = address.toLowerCase();
  for (const [i, value] of voterTree.entries()) {
    if (value[0].toLowerCase() === needle) return voterTree.getProof(i);
  }
  return [];
}

export function voterList() {
  if (!voterTree) return [];
  return [...voterTree.entries()].map(([, value]) => value[0]);
}

export const recomputedRoot = voterTree
  ? StandardMerkleTree.of(
      voterList().map((a) => [a]),
      ["address"],
    ).root
  : null;
