import { useState } from "react";
import { api } from "../../api/client";
import type { Profile } from "../../api/schema";
import type { Actions } from "../../app/useAide";
import { Button, TextField } from "../../design/components";

/** How Aide addresses you and when you're free. Both go into every draft. */
export function AboutForm({ profile, actions }: { profile: Profile; actions: Actions }) {
  const [name, setName] = useState(profile.formOfAddress);
  const [free, setFree] = useState(profile.availability);
  const same = name === profile.formOfAddress && free === profile.availability && profile.needsConfirming.length === 0;
  return (
    <form className="form" onSubmit={async (e) => {
      e.preventDefault();
      if (await actions.run(() => api.editProfile({ formOfAddress: name.trim(), availability: free.trim() }))) actions.say("Saved");
    }}>
      <TextField label="What should Aide call you?" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
      <TextField label="When are you usually free?" value={free} maxLength={200} hint="Used when someone asks to meet or call."
        onChange={(e) => setFree(e.target.value)} />
      <div className="form-actions">
        <Button type="submit" variant="primary" disabled={same || !name.trim() || !free.trim()}>
          {profile.needsConfirming.length ? "That's right, save" : "Save"}
        </Button>
      </div>
    </form>
  );
}
