import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { ShieldCheck } from "lucide-react";
import { api, errorMessage } from "../lib/api";
import { useAuth } from "../context/AuthContext";

export default function ChangePasswordForm() {
  const { refresh } = useAuth();
  const navigate = useNavigate();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setError(null);
    if (newPassword !== confirmation) {
      setError("The new passwords do not match.");
      return;
    }
    setBusy(true);
    try {
      await api("/api/profile", {
        method: "PATCH",
        body: JSON.stringify({ action: "change-password", currentPassword, newPassword }),
      });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmation("");
      navigate("/login", { replace: true, state: { passwordChanged: true } });
      await refresh();
    } catch (err) {
      setError(errorMessage(err, "Unable to change your password."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <h3 className="mb-2 flex items-center gap-2 text-lg font-black text-usps-darker">
        <ShieldCheck className="h-5 w-5 text-usps-blue" /> Account Security
      </h3>
      <form onSubmit={submit} className="max-w-md space-y-4">
        <p className="text-sm text-slate-600">Use a unique password of 12–128 characters. Changing it signs you out on every device.</p>
        {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}
        {[
          { id: "current-password", label: "Current password", value: currentPassword, set: setCurrentPassword, autoComplete: "current-password", min: 1 },
          { id: "new-password", label: "New password", value: newPassword, set: setNewPassword, autoComplete: "new-password", min: 12 },
          { id: "confirm-password", label: "Confirm new password", value: confirmation, set: setConfirmation, autoComplete: "new-password", min: 12 },
        ].map((field) => (
          <div key={field.id}>
            <label htmlFor={field.id} className="mb-1 block text-sm font-semibold text-slate-700">{field.label}</label>
            <input id={field.id} type="password" required minLength={field.min} maxLength={128} autoComplete={field.autoComplete}
              value={field.value} onChange={(e) => field.set(e.target.value)} disabled={busy}
              className="w-full rounded-md border-2 border-slate-300 px-4 py-2.5 text-sm outline-none focus:border-usps-blue" />
          </div>
        ))}
        <button type="submit" disabled={busy} className="rounded-full bg-usps-blue px-6 py-2.5 text-sm font-bold text-white hover:bg-usps-dark disabled:opacity-50">
          {busy ? "Changing password…" : "Change password"}
        </button>
      </form>
    </div>
  );
}
