import { loadEnvFile } from "node:process";

/** The CLI and dashboard also run from directories configured entirely by the shell. */
export function loadEnvironment(): void {
  try {
    loadEnvFile();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
}
