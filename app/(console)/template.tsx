import type { ReactNode } from "react";

export default function ConsoleTemplate({
  children,
}: Readonly<{
  children: ReactNode;
}>) {
  return <div className="ch-route-enter">{children}</div>;
}
