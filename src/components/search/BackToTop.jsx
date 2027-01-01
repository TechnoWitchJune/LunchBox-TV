// "↑ Back to top" on the search pages (full search, a row's See all) for
// the mouse: once the results have scrolled the search field away, one
// click brings the page back to the top with the field focused, ready to
// type. The controller has B for this and the keyboard Esc (focusEngine
// backToTop), so it shows only while the mouse is in use.
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useInputState } from "../../utils/inputDevice";

const SHOW_AFTER = 600; // px scrolled

export default function BackToTop() {
  const { t } = useTranslation();
  const { device } = useInputState();
  const [away, setAway] = useState(false);

  useEffect(() => {
    const sc = document.querySelector(".main");
    if (!sc) return;
    const check = () => setAway(sc.scrollTop > SHOW_AFTER);
    check();
    sc.addEventListener("scroll", check, { passive: true });
    return () => sc.removeEventListener("scroll", check);
  }, []);

  if (!away || device !== "mouse") return null;
  return (
    <button
      type="button"
      className="back-to-top"
      data-back-to-top
      data-gamepad-ignore
      onClick={() => {
        document
          .querySelector(".main")
          ?.scrollTo({ top: 0, behavior: "smooth" });
        document
          .querySelector("[data-focus-back-target]")
          ?.focus({ preventScroll: true });
      }}
    >
      <span aria-hidden="true">↑</span> {t("hints.backToTop")}
    </button>
  );
}
