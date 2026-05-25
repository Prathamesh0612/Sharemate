import os

filepath = r'c:\Users\agraw\Downloads\sharemate_2-main\frontend\src\pages\Upload.jsx'
with open(filepath, 'r', encoding='utf-8') as f:
    lines = f.readlines()

new_lines = []
skip = False
for line in lines:
    if '<<<<<<<< HEAD' in line or '<<<<<<< HEAD' in line:
        skip = True
        continue
    if '=======' in line and skip:
        skip = False
        continue
    if '>>>>>>>' in line:
        continue
    if not skip:
        new_lines.append(line)

with open(filepath, 'w', encoding='utf-8') as f:
    f.writelines(new_lines)
