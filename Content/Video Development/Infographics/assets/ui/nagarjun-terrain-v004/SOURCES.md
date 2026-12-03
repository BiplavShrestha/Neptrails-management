# Nagarjun terrain background

The shaded relief and 50 m contours use Copernicus DEM GLO-30. The source is a digital surface model with approximately 30 m horizontal sampling. We cropped it to a 6.5 km square around the hike, projected to WGS 84 / UTM zone 45N (EPSG:32645), and shaded the slopes with northwest light. The 2,400 px output supports smooth editing and camera motion. [Dataset and license](https://dataspace.copernicus.eu/explore-data/data-collections/copernicus-contributing-missions/collections-description/COP-DEM) · [Original DEM tile](https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_N27_00_E085_00_DEM/Copernicus_DSM_COG_10_N27_00_E085_00_DEM.tif)

Produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved.

The [PNG](terrain.png) has a [world file](terrain.pgw) and [explicit CRS and edge bounds](terrain.json). Use the same bounds for the [cropped GeoTIFF](nagarjun-surface.tif). The [build script](build-relief.py) uses GDAL, NumPy and Pillow and accepts the original DEM tile as its input.
