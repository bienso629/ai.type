from typing import Optional, Tuple

import numpy as np
import torch
import torch.nn as nn
from skimage import measure


def _skimage_marching_cubes(vol: torch.Tensor, level_val: float = 0.0) -> Tuple[torch.FloatTensor, torch.LongTensor]:
    vol_np = vol.detach().cpu().numpy().astype(np.float32)
    try:
        verts, faces, _, _ = measure.marching_cubes(vol_np, level=float(level_val))
    except Exception:
        verts = np.zeros((0, 3), dtype=np.float32)
        faces = np.zeros((0, 3), dtype=np.int64)
    # skimage trả verts theo đúng (dim0, dim1, dim2) ứng với meshgrid(indexing="ij")
    # nhưng winding ngược nhẹ so với mcubes C++ nên đảo cột [0, 2, 1] cho pháp tuyến hướng ra ngoài
    if len(faces) > 0:
        faces = faces[:, [0, 2, 1]].copy()
    v_t = torch.from_numpy(np.ascontiguousarray(verts, dtype=np.float32))
    f_t = torch.from_numpy(np.ascontiguousarray(faces, dtype=np.int64))
    return v_t, f_t


class IsosurfaceHelper(nn.Module):
    points_range: Tuple[float, float] = (0, 1)

    @property
    def grid_vertices(self) -> torch.FloatTensor:
        raise NotImplementedError


class MarchingCubeHelper(IsosurfaceHelper):
    def __init__(self, resolution: int) -> None:
        super().__init__()
        self.resolution = resolution
        self.mc_func = _skimage_marching_cubes
        self._grid_vertices: Optional[torch.FloatTensor] = None

    @property
    def grid_vertices(self) -> torch.FloatTensor:
        if self._grid_vertices is None:
            x, y, z = (
                torch.linspace(*self.points_range, self.resolution),
                torch.linspace(*self.points_range, self.resolution),
                torch.linspace(*self.points_range, self.resolution),
            )
            x, y, z = torch.meshgrid(x, y, z, indexing="ij")
            verts = torch.cat(
                [x.reshape(-1, 1), y.reshape(-1, 1), z.reshape(-1, 1)], dim=-1
            ).reshape(-1, 3)
            self._grid_vertices = verts
        return self._grid_vertices

    def forward(
        self,
        level: torch.FloatTensor,
    ) -> Tuple[torch.FloatTensor, torch.LongTensor]:
        level_grid = -level.view(self.resolution, self.resolution, self.resolution)
        v_pos, t_pos_idx = self.mc_func(level_grid, 0.0)
        v_pos = v_pos / max(1.0, float(self.resolution - 1))
        return v_pos.to(level.device), t_pos_idx.to(level.device)
