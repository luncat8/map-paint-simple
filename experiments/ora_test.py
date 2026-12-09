# owns: independent ZIP and XML validation of the OpenRaster encoder
# edit for: editable layers, texture payloads, and archive interoperability
import json
import pathlib
import subprocess
import tempfile
import xml.etree.ElementTree as ET
import zipfile

root = pathlib.Path(__file__).resolve().parent.parent
with tempfile.TemporaryDirectory() as directory:
    path = pathlib.Path(directory) / 'test.ora'
    subprocess.run(['node', str(root / 'experiments/ora_test.js'), str(path)], check=True)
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
        assert layers[-1].attrib['name'] == 'Heightmap'
        assert [layer.attrib['visibility'] for layer in layers[:3]] == ['visible', 'hidden', 'visible']
        for layer in layers:
            assert archive.read(layer.attrib['src']).startswith(b'\x89PNG\r\n\x1a\n')
        metadata = json.loads(archive.read('data/mappaint.json'))
        assert metadata['format'] == 'terrain-studio-ora'
        assert metadata['materials'][0]['texture'] == 'data/mappaint/texture-0.png'
        assert metadata['materials'][1]['texture'] is None
        assert archive.read('mergedimage.png').startswith(b'\x89PNG\r\n\x1a\n')
print('ora_editable_zip=pass')
