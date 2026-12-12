export interface CliIo {
  stdin: NodeJS.ReadableStream;
  stdout: (text: string) => void;
  stderr: (text: string) => void;
  env: Record<string, string | undefined>;
  isTTY: boolean;
}

/** Runs the CLI and resolves to the process exit code. Never calls process.exit and never throws. */
export async function main(argv: readonly string[], io: CliIo): Promise<number> {
  void argv;
  void io;
  throw new Error('not implemented');
}
