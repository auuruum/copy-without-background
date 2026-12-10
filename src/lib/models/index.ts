import type { ModelDescriptor } from './types';

export type { ModelDescriptor, ModelSource } from './types';

/** ISNet general-use (xuebinqin/DIS, Apache-2.0) via rembg, converted to fp16 by scripts/models/convert-isnet.py. */
export const ISNET: ModelDescriptor = {
  id: 'isnet-general-use-fp16',
  displayName: 'ISNet (general use)',
  sizeBytes: 90_648_790,
  license: 'Apache-2.0',
  sha256: '0c08662896b4564b4b51df2ce58628abed765993cbb452fc5dae073d4e8731c1',
  source: { kind: 'bundled', path: 'models/isnet-general-use-fp16.onnx' },
  inputSize: 1024,
  inputName: 'input_image',
  outputName: 'output_image',
  mean: [0.5, 0.5, 0.5],
  std: [1, 1, 1],
  outputActivation: 'none',
};

export const MODELS: readonly ModelDescriptor[] = [ISNET];
export const DEFAULT_MODEL_ID = ISNET.id;

export function getModel(id: string): ModelDescriptor | undefined {
  return MODELS.find((m) => m.id === id);
}
