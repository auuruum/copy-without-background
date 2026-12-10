export type ModelSource = { kind: 'bundled'; path: string } | { kind: 'download'; url: string };

export interface ModelDescriptor {
  id: string;
  displayName: string;
  sizeBytes: number;
  license: string;
  sha256: string;
  source: ModelSource;
  /** Square input side; the image is stretched to it (aspect ratio not preserved). */
  inputSize: number;
  inputName: string;
  outputName: string;
  /** Per-channel RGB normalization applied after scaling pixels to 0–1 by the image max. */
  mean: [number, number, number];
  std: [number, number, number];
  /** `sigmoid` when the graph outputs logits. The result is always min-max normalized. */
  outputActivation: 'none' | 'sigmoid';
}
