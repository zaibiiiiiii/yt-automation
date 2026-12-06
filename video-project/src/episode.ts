export interface SceneConfig {
  id: string;
  image: string;
  startSec: number;
  endSec: number;
  zoomFrom: number;
  zoomTo: number;
  panX: [number, number];
  panY: [number, number];
  shake?: number;
  crimsonPulse?: boolean;
}

export interface WordTiming {
  word: string;
  startSec: number;
  endSec: number;
}

export interface CaptionChunk {
  startSec: number;
  endSec: number;
  words: WordTiming[];
}

export const EPISODE = {
  durationSec: 17.7,
  fps: 30,
  scenes: [
    {
      id: "beat-1-hook",
      image: "assets/scene1_trading_floor.jpg",
      startSec: 0,
      endSec: 2.2,
      zoomFrom: 1.12,
      zoomTo: 1.26,
      panX: [0, -20],
      panY: [0, -8],
      shake: 4,
      crimsonPulse: true,
    },
    {
      id: "beat-2-ticker",
      image: "assets/scene5_stock_ticker.jpg",
      startSec: 2.2,
      endSec: 4.0,
      zoomFrom: 1.04,
      zoomTo: 1.18,
      panX: [0, 0],
      panY: [10, -14],
      crimsonPulse: true,
    },
    {
      id: "beat-3-date",
      image: "assets/scene4_empty_desk.jpg",
      startSec: 4.0,
      endSec: 5.95,
      zoomFrom: 1.15,
      zoomTo: 1.04,
      panX: [-18, 18],
      panY: [0, -8],
    },
    {
      id: "beat-4-servers",
      image: "assets/scene2_server_room.jpg",
      startSec: 5.95,
      endSec: 8.6,
      zoomFrom: 1.04,
      zoomTo: 1.22,
      panX: [0, 14],
      panY: [0, -12],
    },
    {
      id: "beat-5-rogue",
      image: "assets/scene5_stock_ticker.jpg",
      startSec: 8.6,
      endSec: 11.7,
      zoomFrom: 1.2,
      zoomTo: 1.06,
      panX: [-16, 16],
      panY: [-10, 14],
      shake: 3,
      crimsonPulse: true,
    },
    {
      id: "beat-6-why-server",
      image: "assets/scene2_server_room.jpg",
      startSec: 11.7,
      endSec: 13.4,
      zoomFrom: 1.28,
      zoomTo: 1.12,
      panX: [22, -22],
      panY: [-8, 8],
      crimsonPulse: true,
    },
    {
      id: "beat-7-why-code",
      image: "assets/scene3_code_anomaly.jpg",
      startSec: 13.4,
      endSec: 15.1,
      zoomFrom: 1.08,
      zoomTo: 1.3,
      panX: [0, 0],
      panY: [0, -10],
      shake: 5,
      crimsonPulse: true,
    },
    {
      id: "beat-8-loop",
      image: "assets/scene1_trading_floor.jpg",
      startSec: 15.1,
      endSec: 17.7,
      zoomFrom: 1.02,
      zoomTo: 1.12,
      panX: [18, 0],
      panY: [8, 0],
      shake: 3,
      crimsonPulse: true,
    },
  ] satisfies SceneConfig[],
  captionChunks: [
    // No caption 0.0-2.15s so it doesn't duplicate HookTitle ("$440M WIPED OUT / IN 45 MINUTES")
    {
      startSec: 2.2,
      endSec: 3.7,
      words: [
        { word: "IN", startSec: 2.222, endSec: 2.326 },
        { word: "45", startSec: 2.326, endSec: 3.009 },
        { word: "MINUTES", startSec: 3.009, endSec: 3.472 },
      ],
    },
    {
      startSec: 3.8,
      endSec: 5.75,
      words: [{ word: "AUGUST 1ST, 2012", startSec: 3.843, endSec: 5.602 }],
    },
    {
      startSec: 5.9,
      endSec: 7.35,
      words: [
        { word: "AT", startSec: 5.961, endSec: 6.053 },
        { word: "9:30 AM", startSec: 6.053, endSec: 7.211 },
      ],
    },
    {
      startSec: 7.4,
      endSec: 9.07,
      words: [
        { word: "KNIGHT", startSec: 7.454, endSec: 7.72 },
        { word: "CAPITAL'S", startSec: 7.731, endSec: 8.206 },
        { word: "SERVERS", startSec: 8.275, endSec: 8.646 },
        { word: "FIRED", startSec: 8.657, endSec: 9.074 },
      ],
    },
    {
      startSec: 9.07,
      endSec: 11.8,
      words: [
        { word: "MILLIONS OF", startSec: 9.074, endSec: 9.803 },
        { word: "ROGUE", startSec: 9.803, endSec: 10.116 },
        { word: "TRADES", startSec: 10.127, endSec: 10.752 },
        { word: "EVERY SECOND", startSec: 10.903, endSec: 11.643 },
      ],
    },
    {
      startSec: 11.95,
      endSec: 13.75,
      words: [
        { word: "ONE SERVER", startSec: 12.025, endSec: 12.558 },
        { word: "STILL RAN", startSec: 12.569, endSec: 13.113 },
        { word: "OLD CODE", startSec: 13.16, endSec: 13.738 },
      ],
    },
    {
      startSec: 13.75,
      endSec: 14.95,
      words: [
        { word: "THAT WAS", startSec: 13.75, endSec: 13.935 },
        { word: "SUPPOSED", startSec: 13.935, endSec: 14.282 },
        { word: "TO BE DEAD", startSec: 14.282, endSec: 14.734 },
      ],
    },
    {
      startSec: 15.05,
      endSec: 16.85,
      words: [
        { word: "$10 MILLION", startSec: 15.104, endSec: 15.856 },
        { word: "GONE", startSec: 15.857, endSec: 16.123 },
        { word: "PER MINUTE", startSec: 16.123, endSec: 16.643 },
      ],
    },
    {
      startSec: 16.95,
      endSec: 17.7,
      words: [
        { word: "AND", startSec: 17.014, endSec: 17.083 },
        { word: "THAT'S", startSec: 17.095, endSec: 17.303 },
        { word: "HOW...", startSec: 17.303, endSec: 17.7 },
      ],
    },
  ] satisfies CaptionChunk[],
};
