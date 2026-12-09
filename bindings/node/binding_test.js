const assert = require("node:assert");
const { test } = require("node:test");
const Parser = require("tree-sitter");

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
