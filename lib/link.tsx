import { forwardRef, type AnchorHTMLAttributes } from "react";
import { Link as RouterLink, useInRouterContext } from "react-router";

export type LinkHref =
  | string
  | {
      pathname: string;
      query?: Record<string, string | number | boolean | null | undefined>;
      hash?: string;
    };

function serializeHref(href: LinkHref): string {
  if (typeof href === "string") return href;
  const params = new URLSearchParams();
  if (href.query) {
    for (const [key, value] of Object.entries(href.query)) {
      if (value !== undefined && value !== null) {
        params.set(key, String(value));
      }
    }
  }
  const search = params.toString();
  const hash = href.hash
    ? href.hash.startsWith("#")
      ? href.hash
      : `#${href.hash}`
    : "";
  return `${href.pathname}${search ? `?${search}` : ""}${hash}`;
}

export type AppLinkProps = Omit<
  AnchorHTMLAttributes<HTMLAnchorElement>,
  "href"
> & {
  href: LinkHref;
  replace?: boolean;
  prefetch?: boolean;
};

export const Link = forwardRef<HTMLAnchorElement, AppLinkProps>(function Link(
  { href, replace, prefetch: _prefetch, ...rest },
  ref,
) {
  const to = serializeHref(href);
  const inRouter = useInRouterContext();
  if (!inRouter) {
    return <a ref={ref} href={to} {...rest} />;
  }
  return <RouterLink ref={ref} to={to} replace={replace} {...rest} />;
});

export default Link;
