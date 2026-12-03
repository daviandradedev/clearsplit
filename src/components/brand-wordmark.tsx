import Image from "next/image";

export function BrandWordmark() {
  return (
    <span className="brand-wordmark">
      <Image
        src="/media/brand/dandrade-dev-light.png"
        alt="dandrade.dev"
        width={420}
        height={72}
        className="brand-wordmark-img brand-wordmark-light"
        priority
      />
      <Image
        src="/media/brand/dandrade-dev-dark.png"
        alt="dandrade.dev"
        width={420}
        height={72}
        className="brand-wordmark-img brand-wordmark-dark"
        priority
      />
    </span>
  );
}
