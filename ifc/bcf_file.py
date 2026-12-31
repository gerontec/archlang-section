"""BCF files (buildingSMART, topics about elements of an IFC model): written as 2.1, read as 2.x and 3.0. Lengths in metres, z up."""
import re
import uuid
import xml.etree.ElementTree as ET
import zipfile

NAMESPACE = uuid.UUID("0b6f5f0e-7c0f-5b59-8a0e-5c1f8a3d2e47")
LIMIT = 20_000_000  # bytes of one unpacked markup
APPROVED = {"approved", "accepted", "freigegeben", "genehmigt"}
REJECTED = {"rejected", "declined", "abgelehnt"}
STATUS = ("Open", "Approved", "Rejected")
TYPES = ("Void request", "Missing void")


def key(*parts):
    return str(uuid.uuid5(NAMESPACE, "/".join(str(p) for p in parts)))


def request_key(plan, r):
    """A request's topic. The box is part of it: a request that moved or grew is a new question, and an old approval does not cover it."""
    return key(plan, "void_request", r["level"], r["id"], *(round(c) for c in (*r["min"], *r["max"])))


def node(parent, tag, text=None, **attributes):
    e = ET.SubElement(parent, tag, {k: str(v) for k, v in attributes.items() if v is not None})
    if text is not None:
        e.text = str(text)
    return e


def xml(root):
    ET.indent(root)
    return ET.tostring(root, encoding="utf-8", xml_declaration=True)


def markup(topic, date, author, view):
    root = ET.Element("Markup")
    e = node(root, "Topic", Guid=topic["guid"], TopicType=topic["type"], TopicStatus="Open")
    node(e, "Title", topic["title"])
    node(e, "Index", topic["index"])
    node(e, "CreationDate", date)
    node(e, "CreationAuthor", author)
    node(e, "Description", topic["description"])
    v = node(root, "Viewpoints", Guid=view)
    node(v, "Viewpoint", "viewpoint.bcfv")
    return xml(root)


def viewpoint(topic, view):
    root = ET.Element("VisualizationInfo", Guid=view)
    parts = node(root, "Components")
    chosen = node(parts, "Selection")
    for g in topic["components"]:
        node(chosen, "Component", IfcGuid=g)
    node(parts, "Visibility", DefaultVisibility="true")
    camera = node(root, "PerspectiveCamera")
    for tag, value in zip(("CameraViewPoint", "CameraDirection", "CameraUpVector"), topic["camera"]):
        p = node(camera, tag)
        for axis, c in zip("XYZ", value):
            node(p, axis, round(float(c), 6))
    node(camera, "FieldOfView", 60)
    return xml(root)


def extensions():
    root = ET.Element("xs:schema", {"xmlns:xs": "http://www.w3.org/2001/XMLSchema"})
    new = node(root, "xs:redefine", schemaLocation="markup.xsd")
    for name, values in (("TopicType", TYPES), ("TopicStatus", STATUS)):
        r = node(node(new, "xs:simpleType", name=name), "xs:restriction", base=name)
        for v in values:
            node(r, "xs:enumeration", value=v)
    return xml(root)


def write(path, plan, topics, author, date):
    version = ET.Element("Version", VersionId="2.1")
    node(version, "DetailedVersion", "2.1")
    project = ET.Element("ProjectExtension")
    node(node(project, "Project", ProjectId=key(plan)), "Name", plan)
    node(project, "ExtensionSchema", "extensions.xsd")
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("bcf.version", xml(version))
        z.writestr("project.bcfp", xml(project))
        z.writestr("extensions.xsd", extensions())
        for topic in topics:
            view = key(topic["guid"], "view")
            z.writestr(f"{topic['guid']}/markup.bcf", markup(topic, date, author, view))
            z.writestr(f"{topic['guid']}/viewpoint.bcfv", viewpoint(topic, view))


def verdict(word):
    word = re.sub(r"[\s.!]+$", "", (word or "").strip()).lower()
    return "approved" if word in APPROVED else "rejected" if word in REJECTED else None


def read(path):
    """{topic guid: {title, status, decision, by, date, comment}}. Only a status, or a comment of just that word, is a decision; if the two disagree there is none."""
    out = {}
    with zipfile.ZipFile(path) as z:
        for item in z.infolist():
            if not item.filename.lower().endswith("markup.bcf"):
                continue
            if item.file_size > LIMIT:
                raise ValueError(f"{item.filename}: {item.file_size} bytes")
            root = ET.fromstring(z.read(item))
            topic = root.find("Topic")
            if topic is None or not topic.get("Guid"):
                continue
            # the text inside a comment is called Comment too; only the outer one has a Guid
            said = sorted(({"by": c.findtext("ModifiedAuthor") or c.findtext("Author") or "", "date": c.findtext("ModifiedDate") or c.findtext("Date") or "", "text": (c.findtext("Comment") or "").strip()}
                           for c in root.iter("Comment") if c.get("Guid")), key=lambda c: c["date"])
            status = topic.get("TopicStatus") or ""
            mine = verdict(status)
            word = next((c for c in reversed(said) if verdict(c["text"])), None)
            other = verdict(word["text"]) if word else None
            by, date = topic.findtext("ModifiedAuthor") or "", topic.findtext("ModifiedDate") or ""
            if not mine and word:
                by, date = word["by"], word["date"]
            free = [c["text"] for c in said if c["text"] and not verdict(c["text"])]
            out[topic.get("Guid").lower()] = {"title": topic.findtext("Title") or "", "status": status, "decision": None if mine and other and mine != other else mine or other,
                                              "unclear": bool(mine and other and mine != other), "by": by, "date": date[:10], "comment": free[-1] if free else ""}
    return out


def merge(files):
    """Answers of several offices: one rejection rejects, an approval needs everyone who was asked."""
    out = {}
    for answers in files:
        for g, new in answers.items():
            old = out.get(g)
            rank = lambda a: {"rejected": 0, None: 1, "approved": 2}[a["decision"]]
            if old and old["decision"] == new["decision"] == "approved":
                new = {**new, "by": ", ".join(dict.fromkeys(filter(None, (old["by"], new["by"])))), "date": max(old["date"], new["date"]), "comment": " / ".join(filter(None, (old["comment"], new["comment"])))}
            out[g] = new if not old or rank(new) <= rank(old) else old
    return out
