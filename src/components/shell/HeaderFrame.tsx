import { forwardRef, type ReactNode } from "react";

type HeaderFrameProps = {
  className: string;
  brand: ReactNode;
  nav?: ReactNode;
  actions: ReactNode;
  /** Class on the right-aligned group; the app uses the discovery name. */
  actionsClassName?: string;
  /** Set only by the app's scroll-aware header. */
  scrollScreen?: string | null;
};

/**
 * The public header skeleton shared by the app shell and the static pages:
 * brand → primary nav → right-aligned actions. Only the controls differ:
 * the app passes buttons with handlers, the zero-JS pages pass links and a
 * GET form.
 */
const HeaderFrame = forwardRef<HTMLElement, HeaderFrameProps>(function HeaderFrame(
  { className, brand, nav, actions, actionsClassName = "gallery-header-actions", scrollScreen },
  ref,
) {
  return (
    <header ref={ref} data-scroll-screen={scrollScreen || undefined} className={className}>
      {brand}
      {nav}
      <div className={actionsClassName}>{actions}</div>
    </header>
  );
});

export default HeaderFrame;
