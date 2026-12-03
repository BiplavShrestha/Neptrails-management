"""Build the georeferenced Nagarjun reel relief from a Copernicus GLO-30 tile."""

import argparse
import json
from pathlib import Path

import numpy as np
from osgeo import gdal
from PIL import Image


BOUNDS = (326250, 3064200, 332750, 3070700)
CRS = "EPSG:32645"
GRID_METRES = 10
OUTPUT_SIZE = 2400


def build(source, folder):
    gdal.UseExceptions()
    surface = gdal.Warp(
        str(folder / "nagarjun-surface.tif"), str(source),
        dstSRS=CRS, outputBounds=BOUNDS, xRes=GRID_METRES, yRes=GRID_METRES,
        resampleAlg="cubic", creationOptions=["COMPRESS=DEFLATE", "PREDICTOR=3"],
    )
    elevation = surface.ReadAsArray().astype(np.float64)
    surface = None
    if elevation.shape != (650, 650) or np.any(~np.isfinite(elevation)) or not 1000 <= elevation.min() < elevation.max() <= 2500:
        raise ValueError("The selected area does not contain the expected Nagarjun elevations")

    # Shade the surface with northwest light and a soft fill. The tint preserves
    # contrast against gold route strokes and cream waypoint labels on a phone.
    south_slope, east_slope = np.gradient(elevation, GRID_METRES)
    light = 0.65 + 0.45 * (east_slope + south_slope)
    shade = np.clip(light / np.sqrt(1 + south_slope**2 + east_slope**2), 0.15, 1.0)
    levels = [1250, 1360, 1480, 1640, 2050]
    palette = [(37, 57, 50), (49, 76, 63), (66, 91, 71), (88, 110, 79), (125, 140, 97)]
    rgb = np.stack([np.interp(elevation, levels, channel) for channel in zip(*palette)], axis=-1)
    rgb *= (0.65 + 0.58 * shade)[..., None]

    # Contours are computed from the same raster as the relief.
    distance_to_contour = np.abs((elevation + 25) % 50 - 25)
    strength = np.maximum(0, 1 - distance_to_contour / 2.1)[..., None]
    rgb += strength * np.array([12, 15, 13])
    raster = Image.fromarray(np.clip(rgb, 0, 255).astype("uint8"), "RGB")
    raster.resize((OUTPUT_SIZE, OUTPUT_SIZE), Image.Resampling.LANCZOS).save(folder / "terrain.png")

    west, south, east, north = BOUNDS
    cell_size = (east - west) / OUTPUT_SIZE
    (folder / "terrain.pgw").write_text(
        f"{cell_size:.12f}\n0\n0\n{-cell_size:.12f}\n"
        f"{west + cell_size / 2:.12f}\n{north - cell_size / 2:.12f}\n",
        encoding="ascii",
    )
    metadata = {
        "crs": CRS,
        "bounds": BOUNDS,
        "bounds_order": ["west", "south", "east", "north"],
        "bounds_type": "outer pixel edges",
        "width": OUTPUT_SIZE,
        "height": OUTPUT_SIZE,
        "elevation_source": "Copernicus DEM GLO-30",
        "elevation_range_metres": [round(elevation.min(), 1), round(elevation.max(), 1)],
        "contour_interval_metres": 50,
        "source_resolution": "nominal 30 m",
        "display_note": "Resampling controls display resolution. Source elevation detail remains nominal 30 m.",
    }
    (folder / "terrain.json").write_text(json.dumps(metadata, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    args = parser.parse_args()
    build(args.source, Path(__file__).resolve().parent)
