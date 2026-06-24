import Link from "next/link";
import { buttonVariants } from "@/components/ui/Button";
import { UploadIcon, WaveIcon } from "@/components/ui/Icons";

export function Header() {
  return (
    <header className="sticky top-0 z-40 border-b border-surface-border bg-surface/80 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
        <Link href="/" className="group flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand text-white shadow-glow">
            <WaveIcon size={20} />
          </span>
          <span className="text-lg font-semibold tracking-tight text-white">
            Stem<span className="text-brand">Me</span>
          </span>
        </Link>

        <nav className="flex items-center gap-2">
          <Link href="/" className={buttonVariants({ variant: "ghost", size: "sm" })}>
            Browse
          </Link>
          <Link href="/upload" className={buttonVariants({ variant: "primary", size: "sm" })}>
            <UploadIcon size={16} />
            Upload
          </Link>
        </nav>
      </div>
    </header>
  );
}
