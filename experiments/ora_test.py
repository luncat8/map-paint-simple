# owns: independent ZIP and XML validation of the OpenRaster encoder
# edit for: archive interoperability checks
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
        assert (image.attrib['w'], image.attrib['h']) == ('1', '1')
        layers = image.find('stack').findall('layer')
        assert [layer.attrib['name'] for layer in layers] == ['A & "B"', 'Height']
        assert [layer.attrib['visibility'] for layer in layers] == ['hidden', 'visible']
        for layer in layers:
            assert archive.read(layer.attrib['src']).startswith(b'\x89PNG\r\n\x1a\n')
        assert archive.read('mergedimage.png') == archive.read(layers[1].attrib['src'])
print('ora_zip=pass')
