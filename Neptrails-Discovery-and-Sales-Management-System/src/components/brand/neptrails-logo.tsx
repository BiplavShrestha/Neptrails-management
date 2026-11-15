import Image from "next/image";

export function NeptrailsLogo() {
  return <span aria-label="NepTrails" role="img" className="inline-flex h-[34px] w-[168px] shrink-0">
    <Image alt="" aria-hidden="true" className="h-full w-full dark:hidden" height={34} src="/brand/neptrails-logo.svg" unoptimized width={168} />
    <Image alt="" aria-hidden="true" className="hidden h-full w-full dark:block" height={34} src="/brand/neptrails-logo-white.svg" unoptimized width={168} />
  </span>;
}
