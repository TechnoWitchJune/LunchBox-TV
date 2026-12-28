// OSK layouts (Phase 2 WP5). Each is rows of keys; a key is a character, or
// one of the actions OnScreenKeyboard understands: shift, symbols, letters,
// space, backspace, left, right, done, enter.
import { base32Filter } from "../../utils/oskEdit";

const ACTIONS = ["shift", "symbols", "space", "backspace", "done"];

export const LAYOUTS = {
  text: {
    pages: {
      letters: [
        ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"],
        ["q", "w", "e", "r", "t", "y", "u", "i", "o", "p"],
        ["a", "s", "d", "f", "g", "h", "j", "k", "l", "'"],
        ["z", "x", "c", "v", "b", "n", "m", ",", ".", "-"],
        ACTIONS,
      ],
      symbols: [
        ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"],
        ["@", "#", "$", "%", "&", "*", "(", ")", "_", "+"],
        ["!", "?", ":", ";", '"', "/", "\\", "=", "[", "]"],
        ["~", "`", "^", "<", ">", "{", "}", "|", "€", "£"],
        ["letters", "space", "backspace", "done"],
      ],
    },
  },
  // Syncthing device IDs and similar pairing codes (§16.1): 32 keys.
  base32: {
    filter: base32Filter,
    pages: {
      letters: [
        ["A", "B", "C", "D", "E", "F", "G", "H"],
        ["I", "J", "K", "L", "M", "N", "O", "P"],
        ["Q", "R", "S", "T", "U", "V", "W", "X"],
        ["Y", "Z", "2", "3", "4", "5", "6", "7"],
        ["backspace", "done"],
      ],
    },
  },
};
