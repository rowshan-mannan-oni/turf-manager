"use client";

import Link from "next/link";
import { useParams, usePathname } from "next/navigation";

const tabs = [
  { segment: "", label: "Overview" },
  { segment: "matches", label: "Matches" },
  { segment: "teams", label: "Teams" },
  { segment: "tournaments", label: "Tournaments" },
  { segment: "stats", label: "Stats" },
  { segment: "turfs", label: "Turfs" },
  { segment: "chat", label: "Chat" },
  { segment: "members", label: "Members" },
];

export function GroupNav() {
  const { id } = useParams<{ id: string }>();
  const pathname = usePathname();
  const base = `/groups/${id}`;

  return (
    <nav aria-label="Group sections" className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
      <ul className="flex min-w-max gap-1 border-b border-white/10">
        {tabs.map((tab) => {
          const href = tab.segment ? `${base}/${tab.segment}` : base;
          const active = pathname === href || (tab.segment !== "" && pathname.startsWith(`${href}/`));
          return (
            <li key={tab.label}>
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                className={`-mb-px block border-b-2 px-3 py-2.5 text-sm font-medium transition sm:px-4 ${
                  active
                    ? "border-emerald-300 text-emerald-200"
                    : "border-transparent text-slate-400 hover:text-slate-100"
                }`}
              >
                {tab.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

export function GroupNavSkeleton() {
  return <div className="h-11 border-b border-white/10" />;
}
