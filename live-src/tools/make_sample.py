"""產生 live/install/sample.pptx：三頁各嵌一個已設定好的題目。
內嵌格式依照 Microsoft office-addin-dev-settings 的 PowerPointPresentationWithContent 範本。"""
import json, sys, uuid
from pathlib import Path
from lxml import etree
from pptx import Presentation
from pptx.opc.package import Part
from pptx.opc.packuri import PackURI
from pptx.util import Emu
from xml.sax.saxutils import quoteattr
root = Path(__file__).resolve().parent.parent
GUID = (root / "tools/guid.txt").read_text().strip()
Q = json.loads((root / "tools/sample.json").read_text())
RT = "http://schemas.microsoft.com/office/2011/relationships/webextension"
IMG = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/image"
WE = "http://schemas.microsoft.com/office/webextensions/webextension/2010/11"
prs = Presentation(); prs.slide_width, prs.slide_height = Emu(12192000), Emu(6858000)
W, H = prs.slide_width, prs.slide_height
for i, q in enumerate(Q, 1):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    img, rimg = slide.part.get_or_add_image_part(str(Path(sys.argv[1]) / f"snap_{q['type']}.png"))
    prop = quoteattr(json.dumps(q, ensure_ascii=False, separators=(",", ":")))
    part = Part(PackURI(f"/ppt/webextensions/webextension{i}.xml"), "application/vnd.ms-office.webextension+xml", prs.part.package, b"")
    r = part.relate_to(img, IMG)
    part._blob = (f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<we:webextension xmlns:we="{WE}" id="{{{str(uuid.uuid4()).upper()}}}">'
        f'<we:reference id="{GUID}" version="1.0.0.0" store="developer" storeType="Registry"/><we:alternateReferences/>'
        f'<we:properties><we:property name="q" value={prop}/></we:properties><we:bindings/>'
        f'<we:snapshot xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:embed="{r}"/></we:webextension>').encode()
    rid = slide.part.relate_to(part, RT)
    xfrm = f'<a:off x="0" y="0"/><a:ext cx="{W}" cy="{H}"/>'
    slide.shapes._spTree.append(etree.fromstring(f'''<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<mc:Choice xmlns:we="{WE}" xmlns:pca="http://schemas.microsoft.com/office/powerpoint/2013/contentapp" Requires="we pca"><p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="2" name="邁傑互動"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr><p:xfrm>{xfrm}</p:xfrm><a:graphic><a:graphicData uri="{WE}"><we:webextensionref r:id="{rid}"/></a:graphicData></a:graphic></p:graphicFrame></mc:Choice>
<mc:Fallback><p:pic><p:nvPicPr><p:cNvPr id="2" name="邁傑互動"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="{rimg}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm>{xfrm}</a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic></mc:Fallback></mc:AlternateContent>'''))
prs.core_properties.title = "邁傑互動 範例"; prs.core_properties.author = "邁傑企管顧問有限公司"
prs.save(root.parent / "live/install/sample.pptx")
