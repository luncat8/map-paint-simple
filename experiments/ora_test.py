# owns: independent ZIP and XML validation of the OpenRaster encoder
# edit for: editable layers, texture payloads, and archive interoperability
import json
import pathlib
import struct
import subprocess
import tempfile
import xml.etree.ElementTree as ET
import zipfile

root = pathlib.Path(__file__).resolve().parent.parent
with tempfile.TemporaryDirectory() as directory:
    path = pathlib.Path(directory) / 'test.ora'
    pack_path = pathlib.Path(directory) / 'terrain-pack.zip'
    subprocess.run(['node', str(root / 'experiments/ora_test.js'), str(path), str(pack_path)], check=True)
    with zipfile.ZipFile(path) as archive:
        entries = archive.infolist()
        assert entries[0].filename == 'mimetype'
        assert entries[0].compress_type == zipfile.ZIP_STORED
        assert archive.read('mimetype') == b'image/openraster'
        assert archive.testzip() is None
        image = ET.fromstring(archive.read('stack.xml'))
        assert (image.attrib['w'], image.attrib['h']) == ('2', '1')
        layers = image.find('stack').findall('layer')
        assert len(layers) == 13
        assert layers[0].attrib['name'] == 'Texture — Water'
        assert layers[1].attrib['name'] == 'Mask — Water'
        assert layers[2].attrib['name'] == 'Texture — Sand'
        assert layers[-1].attrib['name'] == 'Heightmap'
        assert all(layer.attrib['visibility'] == 'hidden' for layer in layers)
        for index, layer in enumerate(layers):
            payload = archive.read(layer.attrib['src'])
            assert payload.startswith(b'\x89PNG\r\n\x1a\n')
            size = struct.unpack('>II', payload[16:24])
            assert size == ((1, 1) if layer.attrib['name'].startswith('Texture') else (2, 1)), (index, size)
        metadata = json.loads(archive.read('data/mappaint.json'))
        assert metadata['format'] == 'terrain-studio-ora'
        assert metadata['version'] == 2
        assert metadata['wrapXY'] is True
        assert metadata['materials'][0]['texture'] == layers[0].attrib['src'] == 'data/layer0.png'
        assert metadata['materials'][0]['custom'] is True
        assert metadata['materials'][1]['texture'] == layers[2].attrib['src'] == 'data/layer2.png'
        assert metadata['materials'][1]['custom'] is False
        assert 'data/mappaint/texture-0.png' not in archive.namelist()
        assert archive.read('mergedimage.png').startswith(b'\x89PNG\r\n\x1a\n')
    with zipfile.ZipFile(pack_path) as archive:
        entries = archive.infolist()
        assert entries[0].filename == 'scene.json'
        assert archive.testzip() is None
        assert 'stack.xml' not in archive.namelist()
        scene = json.loads(archive.read('scene.json'))
        assert scene['format'] == 'terrain-studio-pack'
        assert scene['version'] == 1
        assert scene['wrapXY'] is True
        assert scene['materials'][0]['texture'] == 'textures/water.png'
        assert scene['materials'][0]['mask'] == 'masks/water.png'
        assert scene['materials'][0]['custom'] is True
        assert scene['materials'][1]['custom'] is False
        for material in scene['materials']:
            texture = archive.read(material['texture'])
            mask = archive.read(material['mask'])
            assert struct.unpack('>II', texture[16:24]) == (1, 1)
            assert struct.unpack('>II', mask[16:24]) == (2, 1)
        assert struct.unpack('>II', archive.read('heightmap.png')[16:24]) == (2, 1)
        assert struct.unpack('>II', archive.read('preview.png')[16:24]) == (2, 1)
print('ora_editable_zip=pass')
print('terrain_pack_zip=pass')
