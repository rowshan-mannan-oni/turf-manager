"use client";

import { useState } from "react";

export function CopyInviteLink({ code, groupName }: { code: string; groupName: string }) {
  const [copied, setCopied] = useState(false);

  async function share() {
    const url = `${window.location.origin}/join?code=${code}`;
    const text = `Join "${groupName}" on Turf Manager`;

    // Native share sheet on phones (WhatsApp etc.), clipboard elsewhere.
    if (navigator.share && window.matchMedia("(pointer: coarse)").matches) {
      try {
        await navigator.share({ title: text, text, url });
        return;
      } catch {
        // User dismissed the sheet; fall through to copying.
      }
    }

    await navigator.clipboard.writeText(url);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  }

  return (
    <button className="btn-secondary" type="button" onClick={share}>
      {copied ? "Link copied!" : "Invite friends"}
    </button>
  );
}
