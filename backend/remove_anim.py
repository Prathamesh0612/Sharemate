import re
import os

files = [
    r"c:\Users\agraw\Downloads\Sharemate-main\frontend\src\pages\Upload.jsx",
    r"c:\Users\agraw\Downloads\Sharemate-main\frontend\src\pages\Receive.jsx"
]

def clean_framer_motion(file_path):
    with open(file_path, "r", encoding="utf-8") as f:
        content = f.read()

    # remove motion prefix
    content = re.sub(r'<motion\.([a-zA-Z0-9_]+)', r'<\1', content)
    content = re.sub(r'</motion\.([a-zA-Z0-9_]+)', r'</\1', content)
    
    # remove motion props
    props_to_remove = ['initial', 'animate', 'exit', 'transition', 'whileHover', 'whileTap', 'whileFocus']
    for prop in props_to_remove:
        content = re.sub(r'\s*' + prop + r'=\{\{[\s\S]*?\}\}', '', content)
    
    content = re.sub(r'\s*layoutId="[^"]*"', '', content)
    
    # AnimatePresence
    content = re.sub(r'<AnimatePresence[^>]*>', '<>', content)
    content = re.sub(r'</AnimatePresence>', '</>', content)

    # remove framer-motion import
    content = re.sub(r"import \{.*?motion.*?\} from 'framer-motion';\n?", '', content)

    with open(file_path, "w", encoding="utf-8") as f:
        f.write(content)

for f in files:
    clean_framer_motion(f)
    print(f"Cleaned {f}")
