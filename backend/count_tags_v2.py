import re

file_path = r"c:\Users\agraw\Downloads\Sharemate-main\frontend\src\pages\Upload.jsx"

with open(file_path, "r", encoding="utf-8") as f:
    content = f.read()

# remove comments
content = re.sub(r'//.*?\n', '', content)
content = re.sub(r'/\*.*?\*/', '', content, flags=re.DOTALL)

# Find all tags
open_divs = len(re.findall(r'<div(?!\s*/>)', content))
close_divs = len(re.findall(r'</div>', content))

open_frags = len(re.findall(r'<(?![a-zA-Z0-9/!]).*?>', content)) # matches <> or < ... > if not alphanumeric
# Better fragment regex: matches exactly <>
open_frags = len(re.findall(r'<(?:\s*|)>', content))
close_frags = len(re.findall(r'</\s*>', content))

print(f"Divs: Open={open_divs}, Close={close_divs}, Diff={open_divs - close_divs}")
print(f"Fragments: Open={open_frags}, Close={close_frags}, Diff={open_frags - close_frags}")

# Let's also check for other tags that might be mismatched
tags = re.findall(r'<(/?[a-zA-Z0-9.]+)', content)
stack = []
for tag in tags:
    if tag.startswith('/'):
        tag_name = tag[1:]
        if stack and stack[-1] == tag_name:
            stack.pop()
        else:
            print(f"Mismatched closing tag: {tag} at stack state {stack[-5:]}")
            if stack: stack.pop()
    else:
        # avoid self-closing candidates (though we don't handle them perfectly here)
        if not tag.endswith('/'):
            stack.append(tag)
