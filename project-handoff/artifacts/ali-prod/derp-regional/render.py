import argparse
from pathlib import Path


SITES = {
    "beast01": ("b300-cpu-219", 30000),
    "beast03": ("beast03-cpu-3", 30000),
    "mars2": ("gpu-master-137", 30000),
    "yunqiao": ("yunqiao-cpu-22", 443),
}


def main():
    parser = argparse.ArgumentParser(description="Render a regional Coder DERP relay manifest.")
    parser.add_argument("site", choices=SITES)
    site = parser.parse_args().site
    node, port = SITES[site]
    baseline = Path(__file__).resolve().parent.parent / "derp-beast04" / "01-relay.yaml"
    manifest = baseline.read_text().replace("beast04-cpu-3", node).replace("beast04", site)
    if port == 443:
        manifest = manifest.replace(f"derp.{site}.magikcloud.cn:30000", f"derp.{site}.magikcloud.cn")
    print(manifest, end="")


if __name__ == "__main__":
    main()
