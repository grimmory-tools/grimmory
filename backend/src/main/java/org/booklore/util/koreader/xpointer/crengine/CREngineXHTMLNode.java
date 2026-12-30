package org.booklore.util.koreader.xpointer.crengine;

import org.w3c.dom.Element;
import org.w3c.dom.Node;

import java.util.Locale;
import java.util.Map;
import java.util.stream.IntStream;
import java.util.stream.Stream;

public class CREngineXHTMLNode implements CREngineNode {
    enum Display {
        INHERIT ("inherit"), // Inheritance not implemented: should not be seen, unless specified in CSS, which then behave as inline
        RUBY ("ruby"),    // Behave as inline, but inner content might be wrapped in a table like structure
        RUN_IN ("run-in"),  // Rarely used display type (but used as a solution to inline FB2 footnotes)
        INLINE ("inline"),  // All elements starts being css_d_inline, unless otherwise specified in fb2def.h
        // Above are those that define a mostly inline container, below those that define a mostly block container
        BLOCK ("block"),
        LIST_ITEM_LEGACY ("-cr-list-item-final"), // display: -cr-list-item-final (was used before 20180524 for display: list-item)
        LIST_ITEM_BLOCK("list-item"),  // display: list-item
        INLINE_BLOCK ("inline-block"),
        INLINE_TABLE ("inline-table"), // (needs to be before css_d_table, as we use tests like if: (style->display > css_d_table))
        TABLE ("table"),
        TABLE_ROW_GROUP ("table-row-group"),
        TABLE_HEADER_GROUP ("table-header-group"),
        TABLE_FOOTER_GROUP ("table-footer-group"),
        TABLE_ROW ("table-row"),
        TABLE_COLUMN_GROUP ("table-column-group"),
        TABLE_COLUMN ("table-column"),
        TABLE_CELL ("table-cell"),
        TABLE_CAPTION ("table-caption"),
        NONE ("none"),
        // Below are not in cssdefs but help us be more correct.
        FLEX ("flex"),
        INLINE_FLEX ("inline-flex"),
        GRID ("grid"),
        INLINE_GRID ("inline-grid");

        private final String cssValue;

        Display(String cssValue) {
            this.cssValue = cssValue;
        }

        boolean isInlineContainer() {
            return INHERIT.equals(this) || RUBY.equals(this) || RUN_IN.equals(this) || INLINE.equals(this);
        }

        boolean isBlockContainer() {
            return !isInlineContainer() && !NONE.equals(this);
        }
    }

    enum WhiteSpace {
        NORMAL ("normal"),
        NOWRAP ("nowrap"),
        PRE_WRAP ("pre-wrap"),
        PRE_LINES ("pre-lines"),
        BREAK_SPACES ("break-spaces"),
        PRE ("pre");

        private final String cssValue;

        WhiteSpace(String cssValue) {
            this.cssValue = cssValue;
        }

        boolean isPreserved() {
            return PRE.equals(this) || PRE_WRAP.equals(this) || PRE_LINES.equals(this) || BREAK_SPACES.equals(this);
        }
    }

    private static final Map<String, Display> DEFAULT_DISPLAY = Map.<String, Display>ofEntries(
            Map.entry("a", Display.INLINE),
            Map.entry("abbr", Display.INLINE),
            Map.entry("b", Display.INLINE),
            Map.entry("bdi", Display.INLINE),
            Map.entry("bdo", Display.INLINE),
            Map.entry("blockquote", Display.BLOCK),
            Map.entry("body", Display.BLOCK),
            Map.entry("br", Display.INLINE),
            Map.entry("caption", Display.TABLE_CAPTION),
            Map.entry("cite", Display.INLINE),
            Map.entry("code", Display.INLINE),
            Map.entry("col", Display.TABLE_COLUMN),
            Map.entry("colgroup", Display.TABLE_COLUMN_GROUP),
            Map.entry("dd", Display.BLOCK),
            Map.entry("dfn", Display.INLINE),
            Map.entry("div", Display.BLOCK),
            Map.entry("dl", Display.BLOCK),
            Map.entry("dt", Display.BLOCK),
            Map.entry("em", Display.INLINE),
            Map.entry("footer", Display.BLOCK),
            Map.entry("h1", Display.BLOCK),
            Map.entry("h2", Display.BLOCK),
            Map.entry("h3", Display.BLOCK),
            Map.entry("h4", Display.BLOCK),
            Map.entry("h5", Display.BLOCK),
            Map.entry("h6", Display.BLOCK),
            Map.entry("head", Display.NONE),
            Map.entry("header", Display.BLOCK),
            Map.entry("hgroup", Display.BLOCK),
            Map.entry("hr", Display.BLOCK),
            Map.entry("html", Display.BLOCK),
            Map.entry("i", Display.INLINE),
            Map.entry("kbd", Display.INLINE),
            Map.entry("main", Display.BLOCK),
            Map.entry("mark", Display.INLINE),
            Map.entry("meta", Display.NONE),
            Map.entry("nav", Display.BLOCK),
            Map.entry("ol", Display.BLOCK),
            Map.entry("p", Display.BLOCK),
            Map.entry("pre", Display.BLOCK),
            Map.entry("q", Display.INLINE),
            Map.entry("rp", Display.INLINE),
            Map.entry("rt", Display.INLINE),
            Map.entry("ruby", Display.INLINE),
            Map.entry("s", Display.INLINE),
            Map.entry("samp", Display.INLINE),
            Map.entry("script", Display.NONE),
            Map.entry("section", Display.BLOCK),
            Map.entry("small", Display.INLINE),
            Map.entry("source", Display.NONE),
            Map.entry("span", Display.INLINE),
            Map.entry("strong", Display.INLINE),
            Map.entry("style", Display.NONE),
            Map.entry("sub", Display.INLINE),
            Map.entry("sup", Display.INLINE),
            Map.entry("table", Display.TABLE),
            Map.entry("tbody", Display.TABLE_ROW_GROUP),
            Map.entry("td", Display.TABLE_CELL),
            Map.entry("textarea", Display.BLOCK),
            Map.entry("tfoot", Display.TABLE_FOOTER_GROUP),
            Map.entry("th", Display.TABLE_CELL),
            Map.entry("thead", Display.TABLE_HEADER_GROUP),
            Map.entry("time", Display.INLINE),
            Map.entry("title", Display.NONE),
            Map.entry("tr", Display.TABLE_ROW),
            Map.entry("u", Display.INLINE),
            Map.entry("ul", Display.BLOCK),
            Map.entry("var", Display.INLINE),
            Map.entry("wbr", Display.INLINE)
    );

    private static final Map<String, WhiteSpace> DEFAULT_WHITESPACE = Map.of(
            "pre", WhiteSpace.PRE,
            "style", WhiteSpace.PRE,
            "textarea", WhiteSpace.PRE
    );

    private final CREngineDocument document;
    private final Node node;
    private final Display display;
    private final WhiteSpace whiteSpace;

    public CREngineXHTMLNode(CREngineDocument document, Node node) {
        this.document = document;
        this.node = node;
        this.display = DEFAULT_DISPLAY.getOrDefault(getName(), Display.INLINE);
        this.whiteSpace = DEFAULT_WHITESPACE.getOrDefault(getName(), WhiteSpace.NORMAL);
    }

    public Node getNode() {
        return node;
    }

    public String getId() {
        if (node instanceof Element element) {
            var id = element.getAttribute("id");

            return id.isBlank() ? null : id;
        }

        return null;
    }

    public String getName() {
        if (node.getLocalName() != null) {
            return node.getLocalName().toLowerCase(Locale.ROOT);
        }

        return node.getNodeName().toLowerCase(Locale.ROOT);
    }

    public String getTextContent() {
        return node.getTextContent();
    }

    private boolean isBlockContainer() {
        return display.isBlockContainer();
    }

    private boolean isInlineContainer() {
        return display.isInlineContainer();
    }

    private boolean isWhitespacePreserved() {
        return whiteSpace.isPreserved();
    }

    private static boolean isAddressable(Node node) {
        // If it is an element or text it is addressable.
        // This is because crengine does not implement the `Document`, `Comment`, or any other node types.
        // https://github.com/koreader/crengine/blob/a459d926862ca92ce4701d2c1ecfb7244d2a2a68/crengine/include/lvtinydom.h#L57-L61
        return node.getNodeType() == Node.TEXT_NODE || node.getNodeType() == Node.ELEMENT_NODE;
    }

    @Override
    public final boolean equals(Object o) {
        if (o instanceof CREngineXHTMLNode xhtmlNode) {
            return this.node.equals(xhtmlNode.node);
        }

        return false;
    }

    @Override
    public final int hashCode() {
        return node.hashCode();
    }

    public boolean isDocument() {
        return node.getNodeType() == Node.DOCUMENT_NODE;
    }

    public boolean isText() {
        return node.getNodeType() == Node.TEXT_NODE;
    }

    public boolean isElement() {

        return node.getNodeType() == Node.ELEMENT_NODE;
    }

    public CREngineNode parent() {
        Node parent = node.getParentNode();

        if (parent == null) {
            return null;
        }

        if (
                parent.getNodeName().equalsIgnoreCase("html")
                        || parent.getNodeType() == Node.DOCUMENT_NODE
        ) {
            return document;
        }

        return new CREngineXHTMLNode(document, parent);
    }

    public Stream<CREngineNode> getAddressableChildren() {
        var children = node.getChildNodes();

        return IntStream.range(0, children.getLength())
                .mapToObj(children::item)
                .filter(CREngineXHTMLNode::isAddressable)
                .map(n -> new CREngineXHTMLNode(document, n));
    }
}
