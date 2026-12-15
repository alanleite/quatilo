// Copied from Quatilo's design-system components, with English text only.
import type { ReactNode } from "react";
import { useMessages } from "./messages.ts";

export type NavItemProps = {
  id: string;
  label: ReactNode;
  /** Decorative icon slot. */
  icon?: ReactNode;
  active?: boolean;
  disabled?: boolean;
  /** When set the item is a link; `onSelect` (if also set) is still called on click. */
  href?: string;
  onSelect?: (id: string) => void;
};

/** One entry of the sidebar. Emits `onSelect`; it never decides where the person may go. */
export const NavItem = ({
  id,
  label,
  icon,
  active = false,
  disabled,
  href,
  onSelect,
}: NavItemProps) => {
  const className = `cz-nav-item${active ? " cz-nav-item--active" : ""}`;
  const content = (
    <>
      {icon ? (
        <span className="cz-nav-item__icon" aria-hidden="true">
          {icon}
        </span>
      ) : null}
      <span className="cz-nav-item__label">{label}</span>
    </>
  );
  const current = active ? ({ "aria-current": "page" } as const) : {};
  if (href !== undefined && !disabled) {
    return (
      <a
        className={className}
        href={href}
        onClick={() => onSelect?.(id)}
        {...current}
      >
        {content}
      </a>
    );
  }
  return (
    <button
      type="button"
      className={className}
      disabled={disabled ?? false}
      onClick={() => onSelect?.(id)}
      {...current}
    >
      {content}
    </button>
  );
};

export type NavSection = {
  id: string;
  /** Small caps heading; omit for a section without one. */
  label?: ReactNode;
  items: NavItemProps[];
};

export type AppShellProps = {
  /** Brand area at the top of the sidebar. */
  brand?: ReactNode;
  sidebarAction?: ReactNode;
  sections: NavSection[];
  /** Bottom of the sidebar, for example the current user. */
  footer?: ReactNode;
  /** Left of the top bar. */
  breadcrumb?: ReactNode;
  /** Right of the top bar. */
  topbarEnd?: ReactNode;
  children: ReactNode;
};

/** Sidebar, top bar and main area. Below 760px the sidebar becomes a top strip. */
export const AppShell = ({
  brand,
  sidebarAction,
  sections,
  footer,
  breadcrumb,
  topbarEnd,
  children,
}: AppShellProps) => {
  const { t } = useMessages();
  return (
    <div className="cz-shell">
      <aside className="cz-shell__sidebar">
        {brand ? <div className="cz-shell__brand">{brand}</div> : null}
        {sidebarAction}
        <nav className="cz-shell__nav" aria-label={t("layout.navigation")}>
          {sections.map((section) => (
            <div className="cz-shell__section" key={section.id}>
              {section.label ? (
                <div className="cz-shell__section-label">{section.label}</div>
              ) : null}
              <div className="cz-shell__items">
                {section.items.map((item) => (
                  <NavItem key={item.id} {...item} />
                ))}
              </div>
            </div>
          ))}
        </nav>
        {footer ? <div className="cz-shell__footer">{footer}</div> : null}
      </aside>
      <div className="cz-shell__body">
        <header className="cz-shell__topbar">
          <div className="cz-shell__crumb">{breadcrumb}</div>
          {topbarEnd ? (
            <div className="cz-shell__topbar-end">{topbarEnd}</div>
          ) : null}
        </header>
        <main className="cz-shell__main">{children}</main>
      </div>
    </div>
  );
};

export type BreadcrumbItem = {
  id: string;
  label: ReactNode;
  href?: string;
  onSelect?: (id: string) => void;
};

export type BreadcrumbProps = {
  /** The last item is the current page. */
  items: BreadcrumbItem[];
};

export const Breadcrumb = ({ items }: BreadcrumbProps) => {
  const { t } = useMessages();
  return (
    <nav className="cz-breadcrumb" aria-label={t("layout.breadcrumb")}>
      <ol className="cz-breadcrumb__list">
        {items.map((item, index) => {
          const last = index === items.length - 1;
          return (
            <li className="cz-breadcrumb__item" key={item.id}>
              {last ? (
                <span aria-current="page">{item.label}</span>
              ) : item.href !== undefined ? (
                <a
                  className="cz-breadcrumb__link"
                  href={item.href}
                  onClick={() => item.onSelect?.(item.id)}
                >
                  {item.label}
                </a>
              ) : item.onSelect ? (
                <button
                  type="button"
                  className="cz-breadcrumb__link"
                  onClick={() => item.onSelect?.(item.id)}
                >
                  {item.label}
                </button>
              ) : (
                <span>{item.label}</span>
              )}
              {last ? null : (
                <span className="cz-breadcrumb__sep" aria-hidden="true">
                  /
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
};

export type PageHeaderProps = {
  eyebrow?: ReactNode;
  title: ReactNode;
  intro?: ReactNode;
  /** Status slot, for example a Tag. */
  status?: ReactNode;
  /** Actions slot, for example Buttons. */
  actions?: ReactNode;
  /** Shows a back link when set (with `backLabel`). */
  onBack?: () => void;
  backLabel?: ReactNode;
};

export const PageHeader = ({
  eyebrow,
  title,
  intro,
  status,
  actions,
  onBack,
  backLabel,
}: PageHeaderProps) => (
  <header className="cz-page-header">
    {onBack && backLabel ? (
      <button type="button" className="cz-page-header__back" onClick={onBack}>
        <span aria-hidden="true">←</span> {backLabel}
      </button>
    ) : null}
    <div className="cz-page-header__row">
      <div className="cz-page-header__text">
        {eyebrow ? (
          <div className="cz-page-header__eyebrow">{eyebrow}</div>
        ) : null}
        <h1 className="cz-page-header__title">{title}</h1>
        {intro ? <p className="cz-page-header__intro">{intro}</p> : null}
      </div>
      {status || actions ? (
        <div className="cz-page-header__side">
          {status ? (
            <div className="cz-page-header__status">{status}</div>
          ) : null}
          {actions ? (
            <div className="cz-page-header__actions">{actions}</div>
          ) : null}
        </div>
      ) : null}
    </div>
  </header>
);

export type ReviewLayoutProps = {
  header?: ReactNode;
  /** Main column. */
  children: ReactNode;
  /** Sidebar column (reviewers, steps, ...). */
  sidebar: ReactNode;
  /** Accessible name of the sidebar landmark. */
  sidebarLabel?: string;
  /** The sidebar stays in view while the main column scrolls. */
  stickySidebar?: boolean;
  /** The main column fills the space with no padding or max width (for a canvas). */
  fullBleed?: boolean;
};

/** Main column plus sidebar; stacks below 760px. */
export const ReviewLayout = ({
  header,
  children,
  sidebar,
  sidebarLabel,
  stickySidebar = false,
  fullBleed = false,
}: ReviewLayoutProps) => (
  <div
    className={`cz-review-layout${header ? " cz-review-layout--headed" : ""}${stickySidebar ? " cz-review-layout--sticky" : ""}${
      fullBleed ? " cz-review-layout--bleed" : ""
    }`}
  >
    {header ? <div className="cz-review-layout__header">{header}</div> : null}
    <div className="cz-review-layout__main">{children}</div>
    <aside className="cz-review-layout__sidebar" aria-label={sidebarLabel}>
      <div className="cz-review-layout__sidebar-inner">{sidebar}</div>
    </aside>
  </div>
);
