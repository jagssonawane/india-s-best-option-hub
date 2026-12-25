import { lazy, Suspense, useState } from "react";
import { Compass } from "lucide-react";
import { useInRouterContext, useLocation } from "react-router-dom";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { touchHitArea } from "@/components/ui/touch-target";
import { findRoute } from "@/lib/routes";
import { cn } from "@/lib/utils";

const PageTour = lazy(() => import("./PageTour"));

export interface TourButtonProps {
  /** Key in TOURS when the page has more than one view. Default: the route's path. */
  tour?: string;
  className?: string;
}

/** "Tour": explains every section of the page, one at a time. Starts only on a click. */
export function TourButton(props: TourButtonProps) {
  // Headers are also drawn on their own, without a router: no page, no tour.
  return useInRouterContext() ? <PageTourButton {...props} /> : null;
}

function PageTourButton({ tour, className }: TourButtonProps) {
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  const id = tour ?? findRoute(pathname)?.path;
  if (!id) return null;
  return (
    <>
      <button
        type="button"
        data-tour-button=""
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        className={cn(
          touchHitArea,
          "inline-flex h-6 shrink-0 items-center gap-1 rounded-pill bg-wash-brand px-2 text-label text-primary-ink transition-colors duration-fast hover:bg-control-track focus-visible:shadow-focus focus-visible:outline-none",
          className,
        )}
      >
        <Compass className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
        Tour
      </button>
      {open ? (
        <ErrorBoundary fallback={() => <span className="text-label text-muted-foreground">The tour did not load. Reload the page.</span>}>
          <Suspense fallback={null}>
            <PageTour key={id} id={id} onClose={() => setOpen(false)} />
          </Suspense>
        </ErrorBoundary>
      ) : null}
    </>
  );
}
