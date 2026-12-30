"use client";

import type { Project, PublicProject } from "@spoar/contract";
import type { Nullable, ProjectID } from "@spoar/shared/semantic";
import { Link } from "@/shared/ui/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import type { ComponentType, CSSProperties, SVGProps } from "react";

import { logPath, trafficOptions } from "@/modules/analytics/logs";
import { metricPath, metricView, metricViews } from "@/modules/analytics/metrics";
import { seoPath, seoTab, seoTabs } from "@/modules/analytics/seo";
import { vitalView, vitalViews } from "@/modules/analytics/speed";

import { siteUrl } from "@/shared/config/site";
import { iconMotionHandlers } from "@/shared/ui/icon-motion";
import {
  BookIcon,
  BugIcon,
  ChartIcon,
  CoinIcon,
  FolderIcon,
  GaugeIcon,
  GearIcon,
  ChevronDownIcon,
  GridIcon,
  HomeIcon,
  KeyIcon,
  ListIcon,
  PlayIcon,
  PulseIcon,
  SearchIcon,
  TagIcon,
  UsersIcon,
  ZapIcon,
} from "@/shared/ui/icons";
import { Logo } from "@/shared/ui/logo";
import { Select } from "@/shared/ui/select";

import { ProjectIcon } from "./project-icon";
import { SidebarToggle } from "./sidebar-toggle";
import { useHoverIndicator } from "./use-hover-indicator";

type Props = {
  projects: (Project | PublicProject)[];
  projectsKnown: boolean;
  isAdmin: boolean;
  isOwner: boolean;
  signedIn: boolean;
};

type SubItem = { label: string; hint?: string; href: string; active: boolean };

type Item = {
  label: string;
  href: string;
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  active: boolean;
  children?: SubItem[];
};

type NavItemProps = { item: Item; open: boolean; onToggle: () => void };

const projectSections = [
  "overview",
  "speed",
  "releases",
  "actions",
  "insights",
  "boards",
  "llm",
  "seo",
  "issues",
  "realtime",
  "logs",
  "visitors",
  "sessions",
  "recordings",
];

export function currentProject(pathname: string) {
  const match = /^\/(?:admin\/)?projects\/([^/]+)/.exec(pathname);
  const id = match?.[1] ? decodeURIComponent(match[1]) : null;
  return id === "new" ? null : id;
}

function recordsLlm(projects: Props["projects"], id: Nullable<ProjectID>) {
  return projects.some((entry) => entry.id === id && "llmEnabled" in entry && entry.llmEnabled);
}

function replayOff(projects: Props["projects"], id: Nullable<ProjectID>) {
  return projects.some(
    (entry) => entry.id === id && "replayEnabled" in entry && !entry.replayEnabled,
  );
}

const listSections = ["issues", "visitors"];

/**
 * @name projectSwitchPath
 * @description Where switching to another project leads: the same page of that project, so a
 * switch on the visits tab lands on its visits tab. A page about one record, such as an issue, a
 * visitor or a session, belongs to the project being left, so the switch lands on that section's
 * list instead. Outside a project's pages it is the project's first page.
 *
 * @example
 * projectSwitchPath("/projects/doradb.app/visits", "skriuw.com"); // "/projects/skriuw.com/visits"
 */
export function projectSwitchPath(pathname: string, next: string) {
  const target = `/projects/${encodeURIComponent(next)}`;
  const match = /^\/projects\/[^/]+((?:\/[^/]+)*)\/?$/.exec(pathname);
  if (!match) return target;
  const [section = "", ...rest] = (match[1] ?? "").split("/").filter(Boolean);
  if (section === "sessions") return `${target}/visitors`;
  if (listSections.includes(section)) return `${target}/${section}`;
  return [target, section, ...rest].filter(Boolean).join("/");
}

export function SidebarFoot() {
  return (
    <div className="sidebar-foot">
      <a href={`${siteUrl()}/docs`} className="nav-item" {...iconMotionHandlers}>
        <BookIcon className="size-4 shrink-0 text-muted" />
        <span className="nav-label">Documentation</span>
      </a>
      <SidebarToggle />
    </div>
  );
}

function NavLink({ item }: { item: Item }) {
  const Glyph = item.icon;
  return (
    <Link
      href={item.href}
      aria-current={item.active ? "page" : undefined}
      className="nav-item"
      {...iconMotionHandlers}
    >
      <Glyph className="size-4 shrink-0 text-muted" />
      <span className="nav-label">{item.label}</span>
    </Link>
  );
}

function NavItem({ item, open, onToggle }: NavItemProps) {
  const children = item.children ?? [];
  if (children.length === 0) return <NavLink item={item} />;
  const id = `nav-sub-${item.label.toLowerCase().replaceAll(" ", "-")}`;
  return (
    <>
      <div className="nav-row">
        <NavLink item={item} />
        <button
          type="button"
          className="nav-expand"
          aria-expanded={open}
          aria-controls={id}
          aria-label={`${open ? "Hide" : "Show"} ${item.label} pages`}
          onClick={onToggle}
        >
          <ChevronDownIcon className="size-3.5" />
        </button>
      </div>
      <div id={id} className="nav-sub" data-open={open} inert={!open}>
        <ul>
          {children.map((child, index) => (
            <li key={child.href}>
              <Link
                href={child.href}
                aria-current={child.active ? "page" : undefined}
                className="nav-sub-item"
                style={{ "--nav-index": index } as CSSProperties}
              >
                <span className="truncate">{child.label}</span>
                {child.hint ? <span className="nav-sub-hint">{child.hint}</span> : null}
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}

export function Sidebar({ projects, projectsKnown, isAdmin, isOwner, signedIn }: Props) {
  const pathname = usePathname();
  const router = useRouter();
  const [toggled, setToggled] = useState<{ [label: string]: boolean }>({});
  const routed = currentProject(pathname);
  const project =
    routed !== null && (!projectsKnown || projects.some((entry) => entry.id === routed))
      ? routed
      : null;
  const encoded = project ? encodeURIComponent(project) : null;
  const { navRef, indicatorRef } = useHoverIndicator<HTMLElement>();

  const workspace: Item[] = [
    { label: "Home", href: "/", icon: HomeIcon, active: pathname === "/" },
  ];
  if (encoded) {
    const projectPath = `/projects/${encoded}`;
    const segments = pathname.slice(projectPath.length).split("/");
    const section = segments[1] ?? "";
    const detail = segments[2];
    const analytics = pathname.startsWith(projectPath) && !projectSections.includes(section);
    const currentMetric = metricView(section === "" ? undefined : section);
    const currentVital = vitalView(detail);
    workspace.push(
      {
        label: "Overview",
        href: `${projectPath}/overview`,
        icon: GridIcon,
        active: section === "overview",
      },
      {
        label: "Web analytics",
        href: projectPath,
        icon: ChartIcon,
        active: analytics,
        children: metricViews.map((view) => ({
          label: view.label,
          href: metricPath(projectPath, view),
          active: analytics && view.slug === currentMetric.slug,
        })),
      },
      {
        label: "Speed",
        href: `${projectPath}/speed`,
        icon: GaugeIcon,
        active: section === "speed",
        children: vitalViews.map((view) => ({
          label: view.short,
          hint: view.label,
          href: `${projectPath}/speed/${view.slug}`,
          active: section === "speed" && view.slug === currentVital.slug,
        })),
      },
      {
        label: "Releases",
        href: `${projectPath}/releases`,
        icon: TagIcon,
        active: section === "releases",
      },
      {
        label: "Realtime",
        href: `${projectPath}/realtime`,
        icon: PulseIcon,
        active: section === "realtime",
      },
    );
    if (signedIn) {
      workspace.push(
        {
          label: "Logs",
          href: `${projectPath}/logs`,
          icon: ListIcon,
          active: section === "logs",
          children: trafficOptions.map((option) => ({
            label: option.label,
            href: logPath(projectPath, option.value),
            active: section === "logs" && (detail ?? "human") === option.value,
          })),
        },
        {
          label: "Issues",
          href: `${projectPath}/issues`,
          icon: BugIcon,
          active: section === "issues",
        },
        {
          label: "Visitors",
          href: `${projectPath}/visitors`,
          icon: UsersIcon,
          active: section === "visitors" || section === "sessions",
        },
      );
    }
    if (signedIn && !replayOff(projects, project)) {
      workspace.push({
        label: "Recordings",
        href: `${projectPath}/recordings`,
        icon: PlayIcon,
        active: section === "recordings",
      });
    }
    if (signedIn) {
      workspace.push(
        {
          label: "Boards",
          href: `${projectPath}/boards`,
          icon: GridIcon,
          active: section === "boards",
        },
        {
          label: "Insights",
          href: `${projectPath}/insights`,
          icon: ListIcon,
          active: section === "insights",
        },
      );
    }
    if (recordsLlm(projects, project)) {
      workspace.push({
        label: "AI costs",
        href: `${projectPath}/llm`,
        icon: CoinIcon,
        active: section === "llm",
      });
    }
    if (isAdmin) {
      workspace.push({
        label: "Actions",
        href: `${projectPath}/actions`,
        icon: ZapIcon,
        active: section === "actions",
      });
      workspace.push({
        label: "SEO",
        href: seoPath(projectPath, "check"),
        icon: SearchIcon,
        active: section === "seo",
        children: seoTabs.map((tab) => ({
          label: tab.label,
          href: seoPath(projectPath, tab.value),
          active: section === "seo" && seoTab(detail) === tab.value,
        })),
      });
      workspace.push({
        label: "Settings",
        href: `/admin/projects/${encoded}`,
        icon: GearIcon,
        active: pathname === `/admin/projects/${encoded}`,
      });
    }
  }
  const manage: Item[] = [
    {
      label: "Projects",
      href: "/admin/projects",
      icon: FolderIcon,
      active: pathname === "/admin/projects" || pathname === "/admin/projects/new",
    },
    {
      label: "API tokens",
      href: "/admin/tokens",
      icon: KeyIcon,
      active: pathname === "/admin/tokens",
    },
    ...(isOwner
      ? [
          {
            label: "Members",
            href: "/admin/members",
            icon: UsersIcon,
            active: pathname === "/admin/members",
          },
        ]
      : []),
  ];

  return (
    <aside className="sidebar">
      <div className="sidebar-panel">
        <div className="sidebar-head">
          <div className="sidebar-brand">
            <Logo className="size-6" />
            <span className="nav-label text-sm font-medium">Spoar</span>
          </div>
          <div className="sidebar-switch">
            <Select
              variant="switcher"
              label="Project"
              value={project ?? ""}
              options={[
                { value: "", label: "All projects" },
                ...projects.map((entry) => ({ value: entry.id, label: entry.name })),
              ]}
              onChange={(next) => router.push(next ? projectSwitchPath(pathname, next) : "/")}
            />
          </div>
        </div>

        <nav ref={navRef} className="sidebar-nav" aria-label="Dashboard">
          <span ref={indicatorRef} className="nav-hover" aria-hidden="true" />
          <ul>
            {workspace.map((item) => (
              <li key={item.href}>
                <NavItem
                  item={item}
                  open={toggled[item.label] ?? item.active}
                  onToggle={() =>
                    setToggled((current) => ({
                      ...current,
                      [item.label]: !(current[item.label] ?? item.active),
                    }))
                  }
                />
              </li>
            ))}
          </ul>
          {projects.length > 0 ? (
            <div className="sidebar-group sidebar-projects">
              <p className="sidebar-group-label">Projects</p>
              <ul>
                {projects.map((entry) => (
                  <li key={entry.id}>
                    <Link
                      href={projectSwitchPath(pathname, entry.id)}
                      aria-current={entry.id === project ? "true" : undefined}
                      className="nav-item nav-project"
                      title={entry.domain}
                    >
                      <ProjectIcon id={entry.id} name={entry.name} domain={entry.domain} />
                      <span className="nav-label grid min-w-0">
                        <span className="truncate">{entry.name}</span>
                        <span className="nav-project-domain truncate">{entry.domain}</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {isAdmin ? (
            <div className="sidebar-group">
              <p className="sidebar-group-label">Manage</p>
              <ul>
                {manage.map((item) => (
                  <li key={item.href}>
                    <NavLink item={item} />
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </nav>

        <SidebarFoot />
      </div>
    </aside>
  );
}
