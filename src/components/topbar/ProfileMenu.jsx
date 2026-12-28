import { useState } from "react";
import { useTranslation } from "react-i18next";
import QuickActionsMenu from "../quickActions/QuickActionsMenu";
import ConfirmModal from "../ConfirmModal";
import Avatar from "../profiles/Avatar";
import PinPad from "../profiles/PinPad";
import { useDialog } from "../../utils/useDialog";
import { useSession, sessionStore } from "../../store/session";

/**
 * Profile menu (§17.5 WP3), from the top-bar avatar or gamepad Start:
 * other profiles (one click, PIN if set) · Manage profiles · Settings ·
 * Help & shortcuts · Quit (confirmed).
 */
export default function ProfileMenu({ anchorEl, onClose, onSettings, onHelp }) {
  const { t } = useTranslation();
  const profiles = useSession((s) => s.profiles);
  const active = useSession((s) => s.profile);
  const [step, setStep] = useState({ kind: "menu" }); // menu | pin | quit
  const [error, setError] = useState(null);
  // The PIN step is its own dialog (the menu and the quit confirm are).
  const pinRef = useDialog(onClose, {
    enabled: step.kind === "pin",
    returnFocus: anchorEl,
  });

  const r = anchorEl?.getBoundingClientRect?.();
  const anchor = r
    ? { x: r.right, y: r.bottom + 6 }
    : { x: window.innerWidth, y: 56 };

  const switchTo = async (p) => {
    try {
      await sessionStore.getState().switchTo(p.id);
    } catch (e) {
      setError(String(e?.message || e));
    }
  };

  if (step.kind === "pin") {
    const p = step.profile;
    return (
      <div ref={pinRef} className="profile-menu-pin qa-overlay">
        <div className="profile-menu-pin-panel">
          <Avatar profile={p} size={80} />
          <PinPad
            title={t("profiles.pinFor", { name: p.name })}
            onCancel={onClose}
            onSubmit={async (pin) => {
              const ok = await sessionStore.getState().verifyPin(p.id, pin);
              if (ok) await switchTo(p);
              return ok;
            }}
          />
          {error && (
            <div className="profile-error" role="alert">
              {error}
            </div>
          )}
        </div>
      </div>
    );
  }

  if (step.kind === "quit") {
    return (
      <ConfirmModal
        title={t("profileMenu.quitConfirmTitle")}
        body={t("profileMenu.quitConfirmBody")}
        confirmLabel={t("profileMenu.quit")}
        onCancel={onClose}
        onConfirm={() => {
          onClose();
          window.electron?.quitApp?.();
        }}
      />
    );
  }

  const others = profiles.filter((p) => p.id !== active?.id);
  const groups = [
    others.map((p) => ({
      id: `profile:${p.id}`,
      icon: <Avatar profile={p} size={24} />,
      label: p.name,
      hint: p.has_pin ? "🔒" : undefined,
    })),
    [
      { id: "manage", label: t("profileMenu.manage") },
      { id: "settings", label: t("profileMenu.settings") },
      { id: "help", label: t("profileMenu.help") },
    ],
    [{ id: "quit", label: t("profileMenu.quit"), danger: true }],
  ].filter((g) => g.length);

  return (
    <QuickActionsMenu
      anchor={anchor}
      title={active?.name || t("profileMenu.title")}
      groups={groups}
      returnFocus={anchorEl}
      onClose={onClose}
      placement="anchor"
      onSelect={(id) => {
        if (id.startsWith("profile:")) {
          const p = others.find((o) => `profile:${o.id}` === id);
          if (!p) return;
          if (p.has_pin) setStep({ kind: "pin", profile: p });
          else switchTo(p);
          return;
        }
        if (id === "quit") return setStep({ kind: "quit" });
        onClose();
        if (id === "manage")
          sessionStore.getState().switchProfile({ manage: true });
        else if (id === "settings") onSettings();
        else if (id === "help") onHelp();
      }}
    />
  );
}
