"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

type Channel = { href: string; label: string; color?: string };

export function ChatChannels({ channels }: { channels: Channel[] }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Chats" className="-mx-4 overflow-x-auto px-4 lg:mx-0 lg:px-0">
      <ul className="flex min-w-max gap-2 lg:min-w-0 lg:flex-col">
        {channels.map((channel) => {
          const active = pathname === channel.href;
          return (
            <li key={channel.href}>
              <Link
                href={channel.href}
                aria-current={active ? "page" : undefined}
                className={`flex items-center gap-2 rounded-xl px-3 py-2 text-sm transition ${
                  active ? "bg-emerald-300/15 text-emerald-100" : "text-slate-300 hover:bg-white/[0.06]"
                }`}
              >
                {channel.color ? (
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: channel.color }} />
                ) : (
                  <span aria-hidden="true">#</span>
                )}
                <span className="truncate">{channel.label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
