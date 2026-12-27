// System power from the rail's Power menu: sleep, restart, shut down.
// (Exit LunchBox TV uses the existing "quit-app".) The renderer confirms
// first; this only runs the platform's own command.
//
// LUNCHBOX_POWER_DRY_RUN=1 (set by tools/drive.mjs) never runs anything: it
// returns what it would have run, so UI scenarios can't power off the
// machine they run on.
const { ipcMain } = require("electron");
const { execFile } = require("child_process");

const ACTIONS = ["sleep", "restart", "shutdown"];

/** [file, args] for an action on a platform, or null if unsupported. */
function powerCommand(action, platform) {
  if (!ACTIONS.includes(action)) return null;
  if (platform === "darwin") {
    if (action === "sleep") return ["pmset", ["sleepnow"]];
    // System Events asks apps to quit nicely (macOS may ask once for
    // permission to control System Events).
    const verb = action === "restart" ? "restart" : "shut down";
    return ["osascript", ["-e", `tell application "System Events" to ${verb}`]];
  }
  if (platform === "win32") {
    if (action === "sleep")
      return ["rundll32.exe", ["powrprof.dll,SetSuspendState", "0,1,0"]];
    return ["shutdown", [action === "restart" ? "/r" : "/s", "/t", "0"]];
  }
  if (platform === "linux") {
    const verb = { sleep: "suspend", restart: "reboot", shutdown: "poweroff" };
    return ["systemctl", [verb[action]]];
  }
  return null;
}

function register() {
  ipcMain.handle("system-power", (_, action) => {
    const cmd = powerCommand(action, process.platform);
    if (!cmd) return { ok: false, error: "unsupported" };
    if (process.env.LUNCHBOX_POWER_DRY_RUN === "1")
      return { ok: true, dryRun: true, command: [cmd[0], ...cmd[1]] };
    return new Promise((resolve) => {
      execFile(cmd[0], cmd[1], { timeout: 15000 }, (err) =>
        resolve(err ? { ok: false, error: err.message } : { ok: true }),
      );
    });
  });
}

module.exports = { register, powerCommand, ACTIONS };
