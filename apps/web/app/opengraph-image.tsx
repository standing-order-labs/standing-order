import { ImageResponse } from "next/og";

export const runtime = "edge";
export const alt = "Standing Order";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          alignItems: "flex-start",
          justifyContent: "center",
          backgroundColor: "#0b0f19",
          color: "#f5f7fa",
          padding: "80px",
          fontFamily: "sans-serif",
        }}
      >
        <div
          style={{
            fontSize: 28,
            letterSpacing: 4,
            textTransform: "uppercase",
            color: "#7dd3fc",
            marginBottom: 24,
          }}
        >
          Stellar / Soroban
        </div>
        <div style={{ fontSize: 88, fontWeight: 700, lineHeight: 1.05 }}>Standing Order</div>
        <div style={{ fontSize: 32, marginTop: 24, color: "#aab2c0", maxWidth: 900 }}>
          Non-custodial recurring payments on Stellar.
        </div>
      </div>
    ),
    { ...size },
  );
}
