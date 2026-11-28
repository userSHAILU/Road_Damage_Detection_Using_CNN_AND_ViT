
# ============================================================
# ROAD VISION AI - DACT-Net
# FILE: backend/app/dactnet.py
# TRAINED MODEL ARCHITECTURE
# ============================================================

import torch
import torch.nn as nn
import torch.nn.functional as F

from torchvision import models


# ============================================================
# 1. MULTI-SCALE RESNET50 BACKBONE
# ============================================================

class MultiScaleResNet(nn.Module):

    def __init__(self):
        super().__init__()

        # Deployment uses weights=None.
        # Trained weights are loaded from the .pth checkpoint.
        net = models.resnet50(weights=None)

        self.stem = nn.Sequential(
            net.conv1,
            net.bn1,
            net.relu,
            net.maxpool
        )

        self.layer1 = net.layer1
        self.layer2 = net.layer2
        self.layer3 = net.layer3

    def forward(self, x):

        x = self.layer1(self.stem(x))

        local = self.layer2(x)

        global_ = self.layer3(local)

        return local, global_


# ============================================================
# 2. OVERLAPPING PATCH TOKEN EMBEDDING
# ============================================================

class PatchEmbedding(nn.Module):

    def __init__(self, d=192):
        super().__init__()

        self.local = nn.Conv2d(
            512,
            d,
            kernel_size=3,
            stride=2,
            padding=0
        )

        self.global_ = nn.Conv2d(
            1024,
            d,
            kernel_size=2,
            stride=2
        )

    def forward(self, local, global_):

        l = self.local(local)
        g = self.global_(global_)

        local_tokens = (
            l.flatten(2).transpose(1, 2)
        )

        global_tokens = (
            g.flatten(2).transpose(1, 2)
        )

        return local_tokens, global_tokens, l


# ============================================================
# 3. DAMAGE-AWARE TOKEN ROUTER
# ============================================================

class DamageRouter(nn.Module):

    def __init__(
        self,
        d=192,
        k_learned=48,
        k_edge=16
    ):
        super().__init__()

        self.score = nn.Sequential(
            nn.LayerNorm(d),
            nn.Linear(d, 96),
            nn.GELU(),
            nn.Linear(96, 1)
        )

        self.k_learned = k_learned
        self.k_edge = k_edge

    def forward(self, tokens, feature_map):

        B, N, D = tokens.shape

        # Learned token importance
        importance = (
            self.score(tokens).squeeze(-1)
        )

        # Structural feature differences
        gray = feature_map.abs().mean(
            dim=1,
            keepdim=True
        )

        dx = F.pad(
            (
                gray[:, :, :, 1:] -
                gray[:, :, :, :-1]
            ).abs(),
            (0, 1, 0, 0)
        )

        dy = F.pad(
            (
                gray[:, :, 1:, :] -
                gray[:, :, :-1, :]
            ).abs(),
            (0, 0, 0, 1)
        )

        edge = (dx + dy).flatten(1)

        # Select 48 learned tokens
        learned = importance.topk(
            self.k_learned,
            dim=1
        ).indices

        # Exclude already selected tokens
        masked = edge.scatter(
            1,
            learned,
            float("-inf")
        )

        # Select 16 structural tokens
        structural = masked.topk(
            self.k_edge,
            dim=1
        ).indices

        indices = torch.cat(
            [learned, structural],
            dim=1
        )

        # Gather selected tokens
        selected = tokens.gather(
            1,
            indices.unsqueeze(-1).expand(
                -1, -1, D
            )
        )

        # Differentiable score scaling
        weights = torch.sigmoid(
            importance.gather(1, indices)
        ).unsqueeze(-1)

        selected = selected * (0.5 + weights)

        return selected, indices, importance, edge


# ============================================================
# 4. SPARSE VISION TRANSFORMER
# ============================================================

class SparseTransformer(nn.Module):

    def __init__(
        self,
        d=192,
        layers=3,
        heads=3
    ):
        super().__init__()

        self.cls = nn.Parameter(
            torch.zeros(1, 1, d)
        )

        self.pos = nn.Parameter(
            torch.zeros(1, 114, d)
        )

        encoder_layer = nn.TransformerEncoderLayer(
            d_model=d,
            nhead=heads,
            dim_feedforward=d * 4,
            dropout=0.1,
            batch_first=True,
            activation="gelu",
            norm_first=True
        )

        self.encoder = nn.TransformerEncoder(
            encoder_layer,
            num_layers=layers,
            enable_nested_tensor=False
        )

        self.norm = nn.LayerNorm(d)

        nn.init.trunc_normal_(
            self.cls,
            std=0.02
        )

        nn.init.trunc_normal_(
            self.pos,
            std=0.02
        )

    def forward(self, local, global_):

        cls_token = self.cls.expand(
            local.size(0),
            -1,
            -1
        )

        x = torch.cat(
            [cls_token, local, global_],
            dim=1
        )

        if x.shape[1] != 114:
            raise ValueError(
                f"Expected 114 tokens, got {x.shape[1]}"
            )

        x = self.encoder(x + self.pos)

        return self.norm(x)[:, 0]


# ============================================================
# 5. COMPLETE DACT-NET CLASSIFIER
# ============================================================

class DACTNet(nn.Module):

    def __init__(self):
        super().__init__()

        self.backbone = MultiScaleResNet()

        self.embedding = PatchEmbedding()

        self.router = DamageRouter()

        self.transformer = SparseTransformer()

        self.cnn_proj = nn.Sequential(
            nn.AdaptiveAvgPool2d(1),
            nn.Flatten(),
            nn.Linear(1024, 192),
            nn.GELU()
        )

        self.fusion = nn.Sequential(
            nn.Linear(384, 192),
            nn.LayerNorm(192),
            nn.GELU(),
            nn.Dropout(0.2)
        )

        self.head = nn.Linear(
            192,
            3
        )

    def forward(self, x):

        local, global_ = self.backbone(x)

        local_tokens, global_tokens, local_map = (
            self.embedding(local, global_)
        )

        selected, _, _, _ = self.router(
            local_tokens,
            local_map
        )

        cls = self.transformer(
            selected,
            global_tokens
        )

        cnn_features = self.cnn_proj(global_)

        fused = self.fusion(
            torch.cat(
                [cls, cnn_features],
                dim=1
            )
        )

        logits = self.head(fused)

        return logits
