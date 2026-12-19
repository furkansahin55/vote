import { StandardMerkleTree } from "@openzeppelin/merkle-tree";
import { deployment } from "./chain.js";

export const voterTree = StandardMerkleTree.load(deployment.voterTree);

export function proofFor(address) {
  const needle = address.toLowerCase();
  for (const [i, value] of voterTree.entries()) {
    if (value[0].toLowerCase() === needle) return voterTree.getProof(i);
  }
  return [];
}

export function voterList() {
  return [...voterTree.entries()].map(([, value]) => value[0]);
}

export function recomputeRoot() {
  return StandardMerkleTree.of(
    voterList().map((a) => [a]),
    ["address"],
  ).root;
}
