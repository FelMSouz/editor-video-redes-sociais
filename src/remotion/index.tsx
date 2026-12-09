import type { FC } from "react";
import { Composition, registerRoot } from "remotion";
import {
  MvpPreview,
  MvpVideo,
  previewSchema,
  type PreviewProps,
  type VideoProps,
  videoSchema,
} from "./Composition";

const RemotionRoot: FC = () => (
  <>
    <Composition<typeof previewSchema, PreviewProps>
      id="MvpPreview"
      schema={previewSchema}
      component={MvpPreview}
      durationInFrames={90}
      fps={30}
      width={1080}
      height={1920}
      defaultProps={{
        primaryColor: "#FFFFFF",
        accentColor: "#FFD700",
        backgroundColor: "#000000",
        fontFamily: "Montserrat, Arial, sans-serif",
        title: "Uma ideia,\num vídeo.",
        caption: "Legendas, cores e movimento em uma composição vertical.",
      }}
    />
    <Composition<typeof videoSchema, VideoProps>
      id="MvpVideo"
      schema={videoSchema}
      component={MvpVideo}
      durationInFrames={90}
      fps={30}
      width={1080}
      height={1920}
      defaultProps={{
        videoSrc: "Bruto/video_bruto.mp4",
        fontFamily: "Montserrat, Arial, sans-serif",
        captionStyle: {
          textColor: "#FFFFFF",
          backgroundColor: "#000000",
          backgroundOpacity: 0.5,
          fontSize: 35,
          fontWeight: 700,
        },
        captions: [],
      }}
    />
  </>
);

registerRoot(RemotionRoot);
