import { describe, it, expect, vi } from "vitest";

vi.mock("electron", () => ({ ipcMain: { handle: vi.fn() } }));
const { powerCommand } = await import("./power.js");

describe("powerCommand", () => {
  it.each([
    ["darwin", "sleep", ["pmset", ["sleepnow"]]],
    [
      "darwin",
      "restart",
      ["osascript", ["-e", 'tell application "System Events" to restart']],
    ],
    [
      "darwin",
      "shutdown",
      ["osascript", ["-e", 'tell application "System Events" to shut down']],
    ],
    [
      "win32",
      "sleep",
      ["rundll32.exe", ["powrprof.dll,SetSuspendState", "0,1,0"]],
    ],
    ["win32", "restart", ["shutdown", ["/r", "/t", "0"]]],
    ["win32", "shutdown", ["shutdown", ["/s", "/t", "0"]]],
    ["linux", "sleep", ["systemctl", ["suspend"]]],
    ["linux", "restart", ["systemctl", ["reboot"]]],
    ["linux", "shutdown", ["systemctl", ["poweroff"]]],
  ])("%s %s", (platform, action, want) => {
    expect(powerCommand(action, platform)).toEqual(want);
  });
  it("unknown actions and platforms are refused", () => {
    expect(powerCommand("rm -rf", "linux")).toBeNull();
    expect(powerCommand("sleep", "aix")).toBeNull();
  });
});
