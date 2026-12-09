const assert = require("node:assert");
const { test } = require("node:test");
const Parser = require("tree-sitter");

test("invalid designer offset retains blob recovery after table compaction", () => {
  const parser = new Parser();
  parser.setLanguage(require("."));
  for (const nested of [false, true]) {
    const property = 'Picture = "X.ctx":&9\n';
    const source = (nested ? "Begin VB.UserControl X\n" + property + "End\n" : property) +
      "Sub Later()\nCall AfterTarget(2)\nEnd Sub\n";
    const root = parser.parse(source).rootNode;
    assert.equal(root.hasError, true);
    const refs = root.descendantsOfType("frm_blob_reference");
    assert.equal(refs.length, 1);
    assert.equal(refs[0].descendantsOfType("ERROR")[0].text, "&");
    assert.equal(refs[0].children.at(-1).text, "9");
    assert.equal(root.descendantsOfType("line_number_top_level_item").length, 0);
    assert.deepEqual(root.descendantsOfType("call_statement").map(n => n.childForFieldName("callee").text), ["AfterTarget"]);
  }
});

test("designer hex offsets preserve the VBA number literal contract and following calls", () => {
  const parser = new Parser();
  parser.setLanguage(require("."));
  const tail =
    'Attribute VB_Name = "X"\r\nSub Probe()\r\nCall Target(1)\r\nEnd Sub\r\nSub Later()\r\nCall AfterTarget(2)\r\nEnd Sub\r\n';
  for (const context of ["root", "begin"]) {
    for (const offset of [
      "0000",
      "0123",
      "003B",
      "003b",
      "ABCDEF",
      "abcdef",
      "0a1CfE",
      "000000000F",
      "1E3",
    ]) {
      const line = `Picture = "X.ctx":${offset} ' blob\r\n`;
      const source =
        "VERSION 5.00\r\n" +
        (context === "root"
          ? line + "Begin VB.UserControl X\r\nEnd\r\n"
          : "Begin VB.UserControl X\r\n" + line + "End\r\n") +
        tail;
      const root = parser.parse(source).rootNode;
      assert.equal(root.hasError, false, context + offset);
      const refs = root.descendantsOfType("frm_blob_reference");
      assert.equal(refs.length, 1);
      const ref = refs[0];
      assert.equal(ref.parent.childForFieldName("value").id, ref.id);
      assert.equal(ref.childForFieldName("offset"), null);
      assert.deepEqual(
        ref.children.map((n) => [n.type, n.isNamed]),
        [
          ["string_literal", true],
          [":", false],
          ["number_literal", true],
        ],
      );
      assert.equal(ref.children[2].text, offset);
      assert.equal(root.descendantsOfType("frm_blob_offset").length, 0);
      for (const n of [ref, ...ref.children]) {
        assert.equal(source.slice(n.startIndex, n.endIndex), n.text);
        assert.equal(n.startIndex, source.indexOf(n.text));
      }
      assert.equal(ref.endIndex, source.indexOf(" ' blob"));
      assert.deepEqual(
        root.descendantsOfType("sub_declaration").map((n) => n.childForFieldName("name").text),
        ["Probe", "Later"],
      );
      assert.deepEqual(
        root.descendantsOfType("call_statement").map((n) => n.childForFieldName("callee").text),
        ["Target", "AfterTarget"],
      );
    }
  }
  for (const offset of [
    "123$",
    "123%",
    "123&",
    "123!",
    "123#",
    "123@",
    "123^",
    "&H2A&",
    "-1",
    "1.25",
    "1E+3",
  ]) {
    const root = parser.parse(`Picture = "X.ctx":${offset}\n`).rootNode;
    assert.equal(root.hasError, false, offset);
    assert.equal(root.descendantsOfType("frm_blob_reference")[0].children[2].text, offset);
  }
  for (const offset of [
    "003B$",
    "003B%",
    "003B&",
    "003B!",
    "003B#",
    "003B@",
    "003B^",
    "003G",
    "",
    "0x003B",
    "&H",
    "003B.1",
  ]) {
    const root = parser.parse(
      `Begin VB.UserControl X\nPicture = "X.ctx":${offset}\nEnd\n`,
    ).rootNode;
    assert.equal(root.hasError, true, offset);
  }
  const procedure = parser.parse(
    'Sub Probe()\nx = 003B\nPicture = "X.ctx":003B\nCall Target(1)\nEnd Sub\n',
  ).rootNode;
  assert.equal(procedure.descendantsOfType("frm_blob_reference").length, 0);
  // These inputs already have ambiguous statement splits; this change does
  // not claim semantic validation of procedure expressions.
  assert.equal(
    procedure.descendantsOfType("call_statement").at(-1).childForFieldName("callee").text,
    "Target",
  );
});

test("designer COM references retain class/file fields and punctuation without changing Object statements", () => {
  const parser = new Parser();
  parser.setLanguage(require("."));
  const header = 'Object = "{6B7E6392-850A-101B-AFC0-4210102A8DA7}#1.2#0"; "missing.ocx"';
  const source = `VERSION 5.00\r\n${header} ' component\r\nBegin VB.UserControl Control1\r\nEnd\r\nAttribute VB_Name = "Control1"\r\nSub Probe()\r\nObject = "ordinary"\r\nObject "argument"\r\nCall Object.Member("argument")\r\nEnd Sub\r\n`;
  const root = parser.parse(source).rootNode;
  assert.equal(root.hasError, false);
  const refs = root.descendantsOfType("frm_object_reference");
  assert.equal(refs.length, 1);
  const ref = refs[0];
  assert.equal(ref.parent.type, "frm_property_statement");
  assert.equal(ref.parent.childForFieldName("name").text, "Object");
  assert.equal(ref.parent.childForFieldName("value").id, ref.id);
  assert.equal(
    ref.childForFieldName("class").text,
    '"{6B7E6392-850A-101B-AFC0-4210102A8DA7}#1.2#0"',
  );
  assert.equal(ref.childForFieldName("file").text, '"missing.ocx"');
  assert.deepEqual(
    ref.children.map((n) => [n.type, n.isNamed]),
    [
      ["string_literal", true],
      [";", false],
      ["string_literal", true],
    ],
  );
  for (const node of [ref, ...ref.children]) {
    assert.equal(node.startIndex, source.indexOf(node.text));
    assert.equal(node.endIndex, node.startIndex + node.text.length);
    assert.equal(Buffer.byteLength(source.slice(0, node.startIndex)), node.startIndex);
    assert.equal(source.slice(node.startIndex, node.endIndex), node.text);
  }
  assert.deepEqual(ref.startPosition, { row: 1, column: 9 });
  assert.deepEqual(ref.endPosition, { row: 1, column: header.length });
  assert.equal(root.descendantsOfType("comment")[0].parent.type, "source_file");
  assert.equal(root.descendantsOfType("assignment_statement").length, 1);
  assert.deepEqual(
    root.descendantsOfType("call_statement").map((n) => n.childForFieldName("callee").text),
    ["Object", "Object.Member"],
  );
  const rejected = parser.parse(
    `Sub Probe()\n${header}\nCall Target(1)\nEnd Sub\nSub Later()\nCall AfterTarget(2)\nEnd Sub\n`,
  ).rootNode;
  assert.equal(rejected.hasError, true);
  assert.equal(rejected.descendantsOfType("frm_object_reference").length, 0);
  assert.deepEqual(
    rejected.descendantsOfType("sub_declaration").map((n) => n.childForFieldName("name").text),
    ["Probe", "Later"],
  );
  assert.deepEqual(
    rejected.descendantsOfType("call_statement").map((n) => n.childForFieldName("callee").text),
    ["Target", "AfterTarget"],
  );
});

test("literal omitted tails preserve callee, fields, punctuation and Unicode ranges", () => {
  const parser = new Parser();
  parser.setLanguage(require("."));
  const source = `Sub 日本語()
    obj.M "𠮷""x", , &H2A&, _
      #1/2/2020#, True, Nothing, Null, Empty
End Sub
`;
  const root = parser.parse(source).rootNode;
  assert.equal(root.hasError, false);
  const calls = root.descendantsOfType("call_statement");
  assert.equal(calls.length, 1, "an omitted tail must not split into another call");
  const call = calls[0];
  const callee = call.childForFieldName("callee");
  assert.equal(callee.text, "obj.M");
  assert.equal(callee.childForFieldName("receiver").text, "obj");
  assert.equal(callee.childForFieldName("member").text, "M");
  const args = call.childForFieldName("arguments");
  assert.equal(args.type, "unparenthesized_argument_list");
  assert.deepEqual(
    args.namedChildren.map((node) => [node.type, node.text]),
    [
      ["string_literal", '"𠮷""x"'],
      ["number_literal", "&H2A&"],
      ["line_continuation", "_\n"],
      ["date_literal", "#1/2/2020#"],
      ["boolean_literal", "True"],
      ["nothing_literal", "Nothing"],
      ["null_literal", "Null"],
      ["empty_literal", "Empty"],
    ],
  );
  const commas = args.children.filter((node) => node.type === ",");
  assert.equal(commas.length, 7);
  assert(commas.every((node) => !node.isNamed && node.endIndex - node.startIndex === 1));
  for (const node of args.namedChildren) {
    assert.equal(node.startIndex, source.indexOf(node.text));
    assert.equal(node.endIndex, node.startIndex + node.text.length);
    assert.equal(source.slice(node.startIndex, node.endIndex), node.text);
    assert.equal(node.parent.id, args.id);
  }
  assert.equal(args.startIndex, source.indexOf('"𠮷""x"'));
  assert.equal(args.endIndex, source.indexOf("Empty") + "Empty".length);
  assert.deepEqual(args.startPosition, { row: 1, column: 10 });
  assert.deepEqual(args.endPosition, { row: 2, column: 44 });
});

test("conditional Event attributes remain siblings inside their selected branch", () => {
  const parser = new Parser();
  parser.setLanguage(require("."));
  const source = `Attribute VB_Name = "Events"
Public Event Ordinary()
Attribute Ordinary.VB_Description = "ordinary"
#If Win64 Then
Public Event Probe(ByVal value As LongPtr)
Attribute Probe.VB_Description = "first"
Attribute Probe.VB_UserMemId = 0
#ElseIf VBA7 Then
Public Event Probe(ByVal value As Long)
Attribute Probe.VB_Description = "second"
#Else
Public Event Probe(ByVal value As Long)
Attribute Probe.VB_Description = "third"
Public Event NextEvent()
Attribute NextEvent.VB_Description = "next"
Public Sub BranchProc()
Call BranchTarget(1)
End Sub
#End If
Public Sub Later()
Call AfterTarget(2)
End Sub
`;
  const root = parser.parse(source).rootNode;
  assert.equal(root.hasError, false);
  const conditional = root.namedChildren.find((node) => node.type === "preprocessor_if");
  const branches = [
    conditional,
    ...conditional.namedChildren.filter((node) =>
      ["preprocessor_elseif", "preprocessor_else"].includes(node.type),
    ),
  ];
  for (const [index, branch] of branches.entries()) {
    const body = branch.childForFieldName("body");
    const events = body.namedChildren.filter((node) => node.type === "event_declaration");
    assert.equal(events[0].childForFieldName("name").text, "Probe");
    assert.equal(events[0].childForFieldName("visibility").text, "Public");
    assert.equal(events[0].endIndex, source.indexOf("\n", events[0].startIndex));
    assert.equal(
      events[0].childForFieldName("parameters").text,
      `(ByVal value As ${index === 0 ? "LongPtr" : "Long"})`,
    );
    const attrs = body.namedChildren.filter((node) => node.type === "attribute_statement");
    assert.equal(attrs.length, [2, 1, 2][index]);
    assert.equal(attrs[0].childForFieldName("name").text, "Probe.VB_Description");
    assert.equal(
      attrs[0].childForFieldName("value").text,
      ['"first"', '"second"', '"third"'][index],
    );
    for (const attr of attrs) {
      assert.equal(source.slice(attr.startIndex, attr.endIndex), attr.text);
      assert.equal(source.indexOf(attr.text), attr.startIndex);
      assert.equal(attr.text.includes("\n"), false);
      assert.equal(attr.parent.id, body.id);
      assert(attr.startIndex >= body.startIndex && attr.endIndex <= body.endIndex);
    }
    assert.equal(events[0].descendantsOfType("attribute_statement").length, 0);
  }
  const lastBody = branches[2].childForFieldName("body");
  assert.equal(
    lastBody.namedChildren
      .filter((node) => node.type === "event_declaration")[1]
      .childForFieldName("name").text,
    "NextEvent",
  );
  assert.equal(
    lastBody.namedChildren.find((node) => node.type === "sub_declaration").childForFieldName("name")
      .text,
    "BranchProc",
  );
  const rootAttrs = root.namedChildren.filter((node) => node.type === "attribute_statement");
  assert.deepEqual(
    rootAttrs.map((node) => node.childForFieldName("name").text),
    ["VB_Name", "Ordinary.VB_Description"],
  );
  assert.equal(
    root.namedChildren.find((node) => node.type === "event_declaration").childForFieldName("name")
      .text,
    "Ordinary",
  );
  assert.equal(
    root.namedChildren.find((node) => node.type === "sub_declaration").childForFieldName("name")
      .text,
    "Later",
  );
  assert.deepEqual(
    root.descendantsOfType("call_statement").map((node) => node.childForFieldName("callee").text),
    ["BranchTarget", "AfterTarget"],
  );
});

test("conditional procedure attributes retain branch ownership", () => {
  const parser = new Parser();
  parser.setLanguage(require("."));
  for (const [header, end] of [
    ["Sub Probe()", "End Sub"],
    ["Function Probe() As Long", "End Function"],
    ["Property Get Probe() As Long", "End Property"],
    ["Property Let Probe(ByVal value As Long)", "End Property"],
    ["Property Set Probe(ByVal value As Object)", "End Property"],
  ]) {
    const source = `#If VBA7 Then
${header}
Attribute Probe.VB_Description = "first"
Call BranchTarget(1)
#ElseIf Win64 Then
${header}
Attribute Probe.VB_Description = "second"
#Else
${header}
Call LegacyTarget(1)
#End If
Call SharedTarget(1)
${end}
Sub Later()
Call AfterTarget(2)
End Sub
`;
    const root = parser.parse(source).rootNode;
    assert.equal(root.hasError, false, header);
    const procedure = root.namedChildren[0];
    assert.equal(procedure.childForFieldName("name").text, "Probe");
    const first = procedure.childForFieldName("consequence_body");
    const alternatives = procedure.childrenForFieldName("alternative_body");
    assert.equal(first.type, "conditional_branch_body");
    assert.equal(first.namedChildren[0].type, "attribute_statement");
    assert.equal(
      first.descendantsOfType("call_statement")[0].childForFieldName("callee").text,
      "BranchTarget",
    );
    assert.equal(alternatives.length, 2);
    assert.equal(
      alternatives[0].descendantsOfType("attribute_statement")[0].text,
      'Attribute Probe.VB_Description = "second"',
    );
    assert.equal(alternatives[1].descendantsOfType("attribute_statement").length, 0);
    assert.equal(
      procedure
        .childForFieldName("body")
        .descendantsOfType("call_statement")[0]
        .childForFieldName("callee").text,
      "SharedTarget",
    );
    const later = root.namedChildren.find((node) => node.type === "sub_declaration");
    assert.equal(later.childForFieldName("name").text, "Later");
    assert.equal(later.parent.type, "source_file");
    assert.deepEqual(
      root.descendantsOfType("call_statement").map((node) => node.childForFieldName("callee").text),
      ["BranchTarget", "LegacyTarget", "SharedTarget", "AfterTarget"],
    );
  }
});

test("can load and parse VBA", () => {
  const parser = new Parser();
  const VBA = require(".");

  assert.doesNotThrow(() => parser.setLanguage(VBA));

  const tree = parser.parse(`
Sub Hello()
    Debug.Print "Hello"
End Sub
`);

  assert.equal(tree.rootNode.type, "source_file");
  assert.equal(tree.rootNode.hasError, false);
});

test("binding parses file io statements", () => {
  const parser = new Parser();
  const VBA = require(".");

  parser.setLanguage(VBA);

  const tree = parser.parse(`
Sub Test()
    Open path For Input As #fileNumber
    Print #fileNumber, "value"
    Close #fileNumber
End Sub
`);

  assert.equal(tree.rootNode.hasError, false);
});

test("rejects declaration keywords after a comma", () => {
  const parser = new Parser();
  const VBA = require(".");

  parser.setLanguage(VBA);

  const malformed = parser.parse(`
Sub Test()
    Dim x As Double, Dim i As Long
    Dim b() As Byte, rEdIm b(10)
End Sub
`);
  const declarators = malformed.rootNode.descendantsOfType("variable_declarator");

  assert.equal(malformed.rootNode.hasError, true);
  assert.equal(
    declarators.some((node) => /^(dim|redim)$/i.test(node.childForFieldName("name").text)),
    false,
  );

  const valid = parser.parse(`
Sub Test()
    Dim x As Double, i As Long
    Dim b() As Byte: ReDim b(10)
End Sub
  `);
  assert.equal(valid.rootNode.hasError, false);
  const validDeclarators = valid.rootNode.descendantsOfType("variable_declarator");
  assert.deepEqual(
    validDeclarators.map((node) => node.childForFieldName("name").text),
    ["x", "i", "b"],
  );
  assert.equal(valid.rootNode.descendantsOfType("redim_statement").length, 1);
});
