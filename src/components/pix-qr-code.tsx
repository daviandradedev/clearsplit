"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import QRCode from "qrcode";

export function PixQrCode({ value, alt }: { value: string; alt: string }) {
  const [dataUrl, setDataUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(value, {
      width: 360,
      margin: 1,
      errorCorrectionLevel: "M",
      color: {
        dark: "#141413",
        light: "#ffffff",
      },
    })
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch(() => {
        if (active) setDataUrl(null);
      });
    return () => {
      active = false;
    };
  }, [value]);

  if (!dataUrl) {
    return <div className="cs-qr-placeholder" aria-hidden="true" />;
  }

  return (
    <div className="cs-qr-frame">
      <Image src={dataUrl} alt={alt} width={180} height={180} unoptimized className="cs-qr-img" />
    </div>
  );
}
