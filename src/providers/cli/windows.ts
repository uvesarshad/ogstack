// ---------------------------------------------------------------------------
// Windows .cmd / .bat shims
// ---------------------------------------------------------------------------

// Node refuses to spawn .cmd/.bat without a shell (CVE-2024-27980), and npm
// installs every global CLI as a .cmd shim. We run the shim through
// `cmd.exe /d /s /c "<line>"` with verbatim arguments and escape each piece
// with the same algorithm cross-spawn uses (https://qntm.org/cmd).
const CMD_META_RX = /([()\][%!^"`<>&|;, *?])/g;

export function escapeCmdArgument(arg: string, doubleEscape = false): string {
  let a = String(arg);
  // Backslashes before a quote are doubled and the quote is escaped (argv rules).
  a = a.replace(/(?=(\\+?)?)\1"/g, "$1$1\\\"");
  // Trailing backslashes are doubled so they don't escape the closing quote.
  a = a.replace(/(?=(\\+?)?)\1$/, "$1$1");
  a = `"${a}"`;
  // Caret-escape cmd.exe metacharacters (including the quotes we just added).
  a = a.replace(CMD_META_RX, "^$1");
  if (doubleEscape) a = a.replace(CMD_META_RX, "^$1");
  return a;
}

export function escapeCmdCommand(command: string): string {
  return command.replace(CMD_META_RX, "^$1");
}

export function isWindowsShim(file: string): boolean {
  return /\.(cmd|bat)$/i.test(file);
}

export interface WindowsShimInvocation {
  file: string;
  args: string[];
  windowsVerbatimArguments: true;
}

export function buildWindowsShimInvocation(shimPath: string, args: string[], comspec = "cmd.exe"): WindowsShimInvocation {
  // `"` can't occur in a Windows file name, and `%` would be expanded by cmd
  // even when escaped in some positions; refuse both instead of guessing.
  if (/["%\0\r\n]/.test(shimPath)) {
    throw new Error("CLI path contains a character that cannot be passed safely to cmd.exe (\" or %).");
  }
  const command = shimPath.replace(/\//g, "\\");
  // Shims under node_modules\.bin re-expand %* through a second cmd parse.
  const doubleEscape = /node_modules[\\/]\.bin[\\/][^\\/]+\.cmd$/i.test(command);
  const line = [escapeCmdCommand(command), ...args.map((a) => escapeCmdArgument(a, doubleEscape))].join(" ");
  return { file: comspec, args: ["/d", "/s", "/c", `"${line}"`], windowsVerbatimArguments: true };
}
