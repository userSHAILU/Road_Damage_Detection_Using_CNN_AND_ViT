
# ============================================================
# ROAD VISION AI - DACT-Net
# FILE: backend/app/inference.py
# ============================================================

import io
import threading
from pathlib import Path

import torch
import torch.nn.functional as F
from PIL import Image, ImageOps, UnidentifiedImageError
from torchvision import transforms

from app.dactnet import DACTNet


BASE_DIR = Path(__file__).resolve().parent.parent

CHECKPOINT_PATH = (
    BASE_DIR
    / "checkpoints"
    / "dactnet_best_25epochs.pth"
)

DEVICE = torch.device(
    "cuda" if torch.cuda.is_available() else "cpu"
)

EXPECTED_CLASSES = [
    "Asphalt Deformation",
    "Crack",
    "Pothole"
]

# Same evaluation preprocessing as the Colab notebook.
preprocess = transforms.Compose([
    transforms.Resize((224, 224)),
    transforms.ToTensor(),
    transforms.Normalize(
        mean=[0.485, 0.456, 0.406],
        std=[0.229, 0.224, 0.225]
    )
])

Image.MAX_IMAGE_PIXELS = 20_000_000


class ModelService:

    def __init__(self):
        self.model = None
        self.classes = None
        self.best_epoch = None
        self.lock = threading.Lock()

    def load(self):
        if not CHECKPOINT_PATH.is_file():
            raise FileNotFoundError(
                f"Checkpoint missing: {CHECKPOINT_PATH}"
            )

        if CHECKPOINT_PATH.stat().st_size == 0:
            raise RuntimeError(
                "The DACT-Net checkpoint is empty (0 bytes). "
                "Download the complete file from Google Drive."
            )

        print("Loading trained DACT-Net...")

        checkpoint = torch.load(
            CHECKPOINT_PATH,
            map_location="cpu",
            weights_only=True
        )

        required = {
            "model_state_dict",
            "classes",
            "epoch"
        }

        if not required.issubset(checkpoint):
            raise RuntimeError(
                "Checkpoint is missing required fields."
            )

        classes = list(checkpoint["classes"])

        if classes != EXPECTED_CLASSES:
            raise RuntimeError(
                f"Unexpected class order: {classes}"
            )

        model = DACTNet()

        # Verify the complete architecture against
        # the weights saved during Colab training.
        model.load_state_dict(
            checkpoint["model_state_dict"],
            strict=True
        )

        model.to(DEVICE)
        model.eval()

        self.model = model
        self.classes = classes
        self.best_epoch = int(checkpoint["epoch"])

        print("DACT-Net loaded successfully.")
        print("Device:", DEVICE)
        print("Best epoch:", self.best_epoch)
        print("Classes:", self.classes)

    def predict(self, file_bytes):

        if self.model is None:
            raise RuntimeError(
                "The DACT-Net model has not been loaded."
            )

        try:
            with Image.open(
                io.BytesIO(file_bytes)
            ) as image:

                image = ImageOps.exif_transpose(image)
                image = image.convert("RGB")
                image.load()

                tensor = preprocess(image)

        except (
            UnidentifiedImageError,
            OSError,
            ValueError,
            Image.DecompressionBombError
        ) as error:
            raise ValueError(
                "Invalid or unsupported road image."
            ) from error

        tensor = tensor.unsqueeze(0).to(DEVICE)

        with self.lock:
            with torch.inference_mode():

                logits = self.model(tensor)

                probabilities = F.softmax(
                    logits.float(),
                    dim=1
                )[0].cpu().tolist()

        predicted_index = max(
            range(len(probabilities)),
            key=lambda i: probabilities[i]
        )

        class_probabilities = {
            name: round(prob * 100, 4)
            for name, prob in zip(
                self.classes,
                probabilities
            )
        }

        return {
            "predicted_class": self.classes[
                predicted_index
            ],
            "confidence_percent": round(
                probabilities[predicted_index] * 100,
                4
            ),
            "class_probabilities": class_probabilities,
            "best_checkpoint_epoch": self.best_epoch,
            "model": "DACT-Net"
        }


model_service = ModelService()
