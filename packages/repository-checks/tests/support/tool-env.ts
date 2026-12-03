import { join } from "node:path";
import { repositoryRoot } from "@repo/test-support";

export function rootBin(name: string): string {
  return join(repositoryRoot(), "node_modules", ".bin", name);
}
