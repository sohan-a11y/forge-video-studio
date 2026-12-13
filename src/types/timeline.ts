export type Vec3 = [number, number, number];

export interface AnimeShot {
  id: string;
  label: string;
  startFrame: number;
  endFrame: number;
  camFrom: Vec3;
  camTo: Vec3;
  lookFrom: Vec3;
  lookTo: Vec3;
  fov: number;
  expression?: "neutral" | "happy" | "angry" | "sad" | "surprised" | "relaxed";
  expressionWeight?: number;
  subtitle?: string;
  highlightWord?: string;
}

export interface RhubarbMouthCue {
  start: number;
  end: number;
  value: string;
}

export interface RhubarbData {
  mouthCues: RhubarbMouthCue[];
}

export interface StationPin {
  id: string;
  name: string;
  sublabel: string;
  position: Vec3;
  appearFrame: number;
  accentColor: string;
}

export interface TransitRoute {
  id: string;
  name: string;
  color: string;
  startFrame: number;
  endFrame: number;
  points: Vec3[];
}

export interface EditorialPhotoCard {
  id: string;
  title: string;
  caption: string;
  credit: string;
  imageFile: string;
  startFrame: number;
  endFrame: number;
}

export interface CaptionCue {
  startFrame: number;
  endFrame: number;
  text: string;
  highlightWord?: string;
}

export interface GeoShot {
  id: string;
  startFrame: number;
  endFrame: number;
  camFrom: Vec3;
  camTo: Vec3;
  lookFrom: Vec3;
  lookTo: Vec3;
  fov: number;
}

export interface GeoCitySceneData {
  title: string;
  kicker: string;
  dataCredit: string;
  audioFile: string;
  shots: GeoShot[];
  stations: StationPin[];
  routes: TransitRoute[];
  photos: EditorialPhotoCard[];
  captions: CaptionCue[];
}
