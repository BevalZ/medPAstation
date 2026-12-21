"""Optional 2-second synthetic tones only. Python 3 standard library."""
import math
import struct
import wave
from pathlib import Path

out = Path(__file__).resolve().parents[1] / 'generated'
out.mkdir(exist_ok=True)
for name, hz in [('main', 440), ('special-demo', 660)]:
    target = out / f'{name}.wav'
    with target.open('xb') as file, wave.open(file, 'wb') as audio:
        audio.setparams((1, 2, 16000, 0, 'NONE', ''))
        audio.writeframes(b''.join(struct.pack('<h', round(2000 * math.sin(2 * math.pi * hz * i / 16000))) for i in range(32000)))
    print(target.name)
