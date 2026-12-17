import re,json,sys,html,urllib.request
REPO='bienso629/ai.type'; SHA='074f8d7bdc2480b1d9c3e34db322bcc38664117d'
NAMES={'windows-installer.yml':'Build Windows Installer','windows-store.yml':'Build Windows Store (AppX)','ubuntu-installer.yml':'Build Ubuntu Installer','macos-installer.yml':'Build macOS Installer','ios-testflight.yml':'Build & Upload to TestFlight'}
# 1) status badge per workflow for branch main (latest run on main)
for wf,name in NAMES.items():
    url=f'https://github.com/{REPO}/actions/workflows/{wf}/badge.svg?branch=main&event=push'
    try:
        svg=urllib.request.urlopen(urllib.request.Request(url,headers={'User-Agent':'curl'}),timeout=20).read().decode('utf-8','ignore')
        st=re.search(r'>(passing|failing|no status|cancelled|skipped|in progress|queued|action required|unknown)<',svg,re.I)
        print(f"{name:32s} | {st.group(1) if st else 'unknown'}")
    except Exception as e:
        print(f"{name:32s} | ERR {e}")
