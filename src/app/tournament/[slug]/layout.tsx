import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Tournament Registration",
  description: "Register for the tournament. Secure your squad's spot now!",
};

export default function TournamentLayout({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ minHeight: "100dvh" }}>
      {children}
    </div>
  );
}
