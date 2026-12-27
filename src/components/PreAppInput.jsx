import { useEffect } from "react";
import { useGamepadNav } from "../utils/useGamepadNav";
import { useKeyboardNav } from "../utils/useKeyboardNav";
import { storage, STORAGE_KEYS } from "../utils/storage";
import OnScreenKeyboard from "./osk/OnScreenKeyboard";
import HintBar from "./HintBar";
import { initRouter } from "../router";
import { ensureInitialFocus } from "../utils/focusEngine";
import { getInputDevice } from "../utils/inputDevice";

/**
 * Controller + keyboard input for the screens before a profile is open
 * (profile picker, profile editor, first-run setup). <App> mounts its own
 * once a profile is active; this one unmounts then.
 *
 * There's no route to pop out here, so B acts as Esc: the PIN pad, the
 * picker's modes and dialogs already handle that.
 */
const esc = () =>
  window.dispatchEvent(
    new KeyboardEvent("keydown", {
      key: "Escape",
      bubbles: true,
      cancelable: true,
    }),
  );

export default function PreAppInput() {
  // The real router is made when a profile opens (session.js → resetRouter);
  // until then the focus engine and hint bar get an empty one.
  initRouter("home");
  useKeyboardNav({ onBack: () => {} });
  useGamepadNav({
    enabled: storage.get(STORAGE_KEYS.GAMEPAD_ENABLED) !== false,
    onBack: esc,
  });
  // Arriving here with the controller (Power → Log out, Switch profile):
  // the ring starts on the picker instead of waiting for a first press.
  useEffect(() => {
    if (getInputDevice() !== "pad") return;
    const id = requestAnimationFrame(() => ensureInitialFocus());
    return () => cancelAnimationFrame(id);
  }, []);
  return (
    <>
      <OnScreenKeyboard />
      <HintBar />
    </>
  );
}
