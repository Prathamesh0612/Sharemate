import re

file_path = r"c:\Users\agraw\Downloads\Sharemate-main\frontend\src\pages\Upload.jsx"

with open(file_path, "r", encoding="utf-8") as f:
    content = f.read()

# remove comments to avoid false positives
content = re.sub(r'//.*?\n', '', content)
content = re.sub(r'/\*.*?\*/', '', content, flags=re.DOTALL)

open_divs = len(re.findall(r'<div(?!\s*/>)', content))
close_divs = len(re.findall(r'</div>', content))

open_frags = len(re.findall(r'<(?![a-zA-Z0-9/!])(?!>)', content)) # matches <>
close_frags = len(re.findall(r'</>', content))

print(f"Divs: Open={open_divs}, Close={close_divs}, Diff={open_divs - close_divs}")
print(f"Fragments: Open={open_frags}, Close={close_frags}, Diff={open_frags - close_frags}")
