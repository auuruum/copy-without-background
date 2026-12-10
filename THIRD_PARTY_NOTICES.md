# Third-party notices

Copy Without Background is MIT-licensed. The extension package also includes the following third-party components.

## ISNet (DIS) model weights

- Source: `isnet-general-use.onnx` from [danielgatis/rembg](https://github.com/danielgatis/rembg) (release `v0.0.0`), exported from [xuebinqin/DIS](https://github.com/xuebinqin/DIS).
- License: Apache License 2.0.
- Modifications: converted to float16 (inputs and outputs kept float32), and MaxPool `ceil_mode` cleared, which is a no-op at the fixed 1024×1024 input. See `scripts/models/convert-isnet.py`.

## ONNX Runtime Web

- Source: [microsoft/onnxruntime](https://github.com/microsoft/onnxruntime) (`onnxruntime-web`).
- License: MIT. Copyright (c) Microsoft Corporation.
