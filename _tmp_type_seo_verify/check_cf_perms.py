import base64, json, re, urllib.request, urllib.error

txt = open("/home/yenai/.cloudflared/cert.pem").read()
m = re.search(r"ARGO TUNNEL TOKEN-----\s*([\s\S]+?)\s*-----END", txt)
d = json.loads(base64.b64decode(m.group(1).strip()))
zid = d["zoneID"]
tok = d["apiToken"]

for name, path in [
    ("zone_info", f"/zones/{zid}"),
    ("dns_www", f"/zones/{zid}/dns_records?name=www.type.vn"),
    ("hsts_setting", f"/zones/{zid}/settings/security_header"),
]:
    req = urllib.request.Request(f"https://api.cloudflare.com/client/v4{path}", headers={"Authorization": f"Bearer {tok}"})
    try:
        with urllib.request.urlopen(req, timeout=10) as r:
            body = json.loads(r.read().decode())
            print(name, "HTTP", r.status, "success=", body.get("success"))
            if name == "zone_info" and body.get("result"):
                print("  zone:", body["result"].get("name"))
            elif name == "dns_www":
                print("  dns:", [(x.get("type"), x.get("name"), x.get("content"), x.get("proxied")) for x in (body.get("result") or [])])
            elif name == "hsts_setting":
                print("  hsts:", body.get("result"))
    except urllib.error.HTTPError as e:
        print(name, "HTTP", e.code, e.read().decode()[:160])
