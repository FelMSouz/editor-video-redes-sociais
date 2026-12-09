import type { FC } from "react";
import { z } from "zod";
import {
  AbsoluteFill,
  OffthreadVideo,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";

export const previewSchema = z.object({
  primaryColor: z.string(),
  accentColor: z.string(),
  backgroundColor: z.string(),
  fontFamily: z.string(),
  title: z.string(),
  caption: z.string(),
});

export type PreviewProps = z.infer<typeof previewSchema>;

export const videoSchema = z.object({
  videoSrc: z.string().min(1),
  fontFamily: z.string(),
  captionStyle: z.object({
    textColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
    backgroundColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
    backgroundOpacity: z.number().min(0).max(1),
    fontSize: z.number().positive(),
    fontWeight: z.number().int().min(1).max(1000),
  }),
  captions: z.array(
    z.object({
      start: z.number().nonnegative(),
      end: z.number().positive(),
      text: z.string(),
    }),
  ),
});

export type VideoProps = z.infer<typeof videoSchema>;

function hexToRgba(hexColor: string, opacity: number): string {
  const red = Number.parseInt(hexColor.slice(1, 3), 16);
  const green = Number.parseInt(hexColor.slice(3, 5), 16);
  const blue = Number.parseInt(hexColor.slice(5, 7), 16);
  return `rgba(${red}, ${green}, ${blue}, ${opacity})`;
}

export const MvpVideo: FC<VideoProps> = ({
  videoSrc,
  fontFamily,
  captionStyle,
  captions,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const currentTime = frame / fps;
  const activeCaption = captions.find(
    (caption) => currentTime >= caption.start && currentTime < caption.end,
  );

  return (
    <AbsoluteFill style={{ backgroundColor: "#000000" }}>
      <OffthreadVideo
        src={staticFile(videoSrc)}
        style={{ height: "100%", objectFit: "cover", width: "100%" }}
      />
      {activeCaption ? (
        <div
          style={{
            alignItems: "center",
            backgroundColor: hexToRgba(
              captionStyle.backgroundColor,
              captionStyle.backgroundOpacity,
            ),
            borderRadius: 10,
            boxSizing: "border-box",
            color: captionStyle.textColor,
            fontFamily,
            fontSize: captionStyle.fontSize,
            fontWeight: captionStyle.fontWeight,
            left: "50%",
            lineHeight: 1.15,
            maxWidth: "calc(100% - 80px)",
            padding: "8px 18px",
            position: "absolute",
            textAlign: "center",
            textShadow: "0 1px 2px rgba(0, 0, 0, 0.35)",
            top: 260,
            transform: "translateX(-50%)",
            width: "max-content",
            whiteSpace: "pre-line",
          }}
        >
          {activeCaption.text}
        </div>
      ) : null}
    </AbsoluteFill>
  );
};

export const MvpPreview: FC<PreviewProps> = ({
  primaryColor,
  accentColor,
  backgroundColor,
  fontFamily,
  title,
  caption,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const entrance = spring({ frame, fps, config: { damping: 20 } });
  const opacity = interpolate(frame, [0, 12, 72, 89], [0, 1, 1, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const translateY = interpolate(frame, [0, 20], [48, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  return (
    <AbsoluteFill
      style={{
        alignItems: "center",
        background: `radial-gradient(circle at 50% 36%, ${accentColor}24 0%, ${backgroundColor} 68%)`,
        color: primaryColor,
        fontFamily,
        justifyContent: "center",
      }}
    >
      <AbsoluteFill
        style={{
          alignItems: "center",
          justifyContent: "center",
          opacity,
          padding: 100,
          transform: `translateY(${translateY}px) scale(${0.96 + entrance * 0.04})`,
        }}
      >
        <div
          style={{
            border: `2px solid ${accentColor}99`,
            borderRadius: 999,
            color: accentColor,
            fontSize: 28,
            fontWeight: 700,
            letterSpacing: 4,
            marginBottom: 52,
            padding: "18px 30px",
          }}
        >
          PRÉVIA DE COMPOSIÇÃO
        </div>
        <h1
          style={{
            fontSize: 104,
            fontWeight: 800,
            letterSpacing: -4,
            lineHeight: 1.08,
            margin: 0,
            maxWidth: 850,
            textAlign: "center",
            whiteSpace: "pre-line",
          }}
        >
          {title}
        </h1>
        <div
          style={{
            backgroundColor: accentColor,
            height: 8,
            margin: "54px 0 42px",
            width: 140,
          }}
        />
        <p
          style={{
            color: primaryColor,
            fontSize: 40,
            fontWeight: 500,
            lineHeight: 1.4,
            margin: 0,
            maxWidth: 760,
            opacity: 0.9,
            textAlign: "center",
          }}
        >
          {caption}
        </p>
        <div
          style={{
            bottom: 56,
            color: primaryColor,
            fontSize: 24,
            letterSpacing: 3,
            opacity: 0.55,
            position: "absolute",
          }}
        >
          1080 × 1920 · 30 FPS
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};
