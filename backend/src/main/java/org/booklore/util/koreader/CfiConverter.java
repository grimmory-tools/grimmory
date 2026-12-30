/*
 *
 * Architecture inspired by epub.js (BSD-2-Clause, futurepress): CFI strings are
 * first parsed into a typed data model (CfiExpression / CfiParser), then resolved
 * against the document via a pluggable DocumentNavigator.
 *
 * The CFI grammar follows the EPUB CFI 1.1 specification (IDPF / W3C public standard).
 *
 * The KOReader XPointer format (/body/DocFragment[N]/body/.../text().O) follows
 * conventions documented in the KOReader / CREngine source code (AGPL-3.0).
 */
package org.booklore.util.koreader;

import org.booklore.util.koreader.cfi.CfiBuilder;
import org.booklore.util.koreader.cfi.CfiExpression;
import org.booklore.util.koreader.cfi.CfiParser;
import org.booklore.util.koreader.cfi.CfiResolver;
import org.booklore.util.koreader.xpointer.XPointerBuilder;
import org.booklore.util.koreader.xpointer.XPointerExpression;
import org.booklore.util.koreader.xpointer.XPointerParser;
import org.booklore.util.koreader.xpointer.XPointerResolver;
import org.w3c.dom.Document;
import org.w3c.dom.Node;

import java.util.*;

/**
 * Bidirectional converter between EPUB CFI expressions and KOReader-style XPointer strings.
 *
 * <p>Typical lifecycle:
 *
 * <pre>{@code
 * CfiConverter conv = new CfiConverter(navigator, spineIndex);
 * XPointerResult xp = conv.cfiToXPointer("epubcfi(/6/2!/4/2/2)");
 * String cfi = conv.xPointerToCfi("/body/DocFragment[1]/body/div[1]/p[1]");
 * }</pre>
 *
 * <p>Static helpers ({@link #extractSpineIndex}, {@link #normalizeProgressXPointer}) operate
 * without a document and can be called before creating a converter instance.
 */
public class CfiConverter {
  private final CfiParser cfiParser = new CfiParser();
  private final CfiBuilder cfiBuilder = new CfiBuilder();
  private final CfiResolver cfiResolver = new CfiResolver();
  private final XPointerParser xPointerParser = new XPointerParser();
  private final XPointerBuilder xPointerBuilder = new XPointerBuilder();
  private final XPointerResolver xPointerResolver = new XPointerResolver();

  private final Document document;
  private final int spineIdx;

  /**
   * Creates a converter for a specific spine item.
   */
  public CfiConverter(Document document, int spineIndex) {
    this.document = document;
    this.spineIdx = spineIndex;
  }

  // -- Static utilities -------------------------------------------------------

  /**
   * Determines the zero-based spine-item index from either a CFI string or a KOReader XPointer.
   *
   * @throws IllegalArgumentException if the format is unrecognised or the value cannot be parsed
   */
  public static int extractSpineIndex(String locator) {
    if (locator == null || locator.isBlank()) {
      throw new IllegalArgumentException("CFI/XPointer string cannot be null or empty");
    }

    CfiParser cfiParser = new CfiParser();

    if (cfiParser.isCfi(locator)) {
      CfiExpression expr = cfiParser.parse(locator);
      return expr.spineIndex();
    }

    XPointerParser xPointerParser = new XPointerParser();

    if (xPointerParser.isXPointer(locator)) {
      XPointerExpression expr = xPointerParser.parse(locator);
      return expr.spineIndex();
    }

    throw new IllegalArgumentException("Unsupported locator format: " + locator);
  }

  /**
   * Strips text-offset and node-suffix components from a KOReader XPointer, leaving only the
   * structural element path. Useful for reading-progress tracking where character precision is
   * unnecessary.
   *
   * @return the normalised XPointer, or {@code null} when the input is {@code null}
   */
  public static String normalizeProgressXPointer(String xpointer) {
    if (xpointer == null) {
      return null;
    }

    var parser = new XPointerParser();

    var expr = parser.parse(xpointer);
    var steps = expr.steps();

    if (!steps.isEmpty() && steps.getLast().isText()) {
      return new XPointerExpression(steps.subList(0, steps.size() - 1)).toString();
    } else {
      return new XPointerExpression(steps).toString();
    }
  }

  // -- Instance conversion methods --------------------------------------------
  private Node findTextNode(Node node) {
    var children = node.getChildNodes();

    for (int i = 0; i < children.getLength(); i++) {
      var child = children.item(i);
      if (child.getNodeType() == Node.TEXT_NODE || child.getNodeType() == Node.CDATA_SECTION_NODE) {
        return child;
      } else {
        var subChild = findTextNode(child);
        if (subChild != null) {
          return subChild;
        }
      }
    }

    return null;
  }

  private DocumentLocator handleLegacyCfi(CfiExpression expression, DocumentLocator locator) {
    var contentSteps = expression.contentSteps();
    var lastContent = contentSteps == null ? null : contentSteps.getLast();
    if (expression.charOffset() == null || lastContent == null || !lastContent.targetsElement()) {
      return locator;
    }

    // If there is a text offset and the last step is targeting an element
    // then we need to find the first possible text node and select that.
    var textNode = findTextNode(locator.node());

    if (textNode == null) {
      // If we cannot find any text nodes, drop the character offset.
      return new DocumentLocator(
              locator.spineIndex(),
              locator.node()
      );
    }

    return new DocumentLocator(
            locator.spineIndex(),
            textNode,
            locator.offset()
    );
  }

  /**
   * Resolves a CFI to a KOReader XPointer result.
   *
   * @throws IllegalArgumentException if the CFI is malformed or targets a different spine item
   */
  public XPointerResult cfiToXPointer(String cfi) {
    var cfiExpression = cfiParser.parse(cfi);

    var locator = cfiResolver.resolve(document, cfiExpression);

    locator = handleLegacyCfi(cfiExpression, locator);

    if (locator.spineIndex() != spineIdx) {
      throw new IllegalArgumentException(
          "CFI spine index "
              + locator.spineIndex()
              + " does not match converter spine index "
              + spineIdx);
    }

    var xpointerExpression = xPointerBuilder.build(locator);

    String xpointer = xpointerExpression.toString();
    String endXpointer = xpointerExpression.toString();

    if (cfiExpression.hasEndRange()) {
      var endCfiExpression = cfiExpression.endRange();
      var endLocator = cfiResolver.resolve(document, endCfiExpression);

      endLocator = handleLegacyCfi(endCfiExpression, endLocator);

      var endXPointerExpression = xPointerBuilder.build(endLocator);
      endXpointer = endXPointerExpression.toString();
    }

    return new XPointerResult(xpointer, xpointer, endXpointer);
  }

  /** Converts a single KOReader XPointer to a CFI string. */
  public String xPointerToCfi(String xpointer) {
    return xPointerToCfi(xpointer, null);
  }

  /**
   * Converts one or two KOReader XPointers (point or range) to a CFI string.
   *
   * <p>When {@code endXPointer} is non-blank a range CFI is produced.
   */
  public String xPointerToCfi(String startXPointer, String endXPointer) {
    var startXPointerExpression = xPointerParser.parse(startXPointer);

    var startLocator = xPointerResolver.resolve(document, startXPointerExpression);

    if (startLocator.spineIndex() != spineIdx) {
      throw new IllegalArgumentException(
              "XPointer spine index "
                      + startLocator.spineIndex()
                      + " does not match converter spine index "
                      + spineIdx);
    }

    var startCfiExpression = cfiBuilder.build(startLocator);

    if (endXPointer == null || endXPointer.isBlank()) {
      return startCfiExpression.toString();
    }

    var endXPointerExpression = xPointerParser.parse(endXPointer);

    var endLocator = xPointerResolver.resolve(document, endXPointerExpression);

    var endCfiExpression = cfiBuilder.build(endLocator);

    if (startCfiExpression.equals(endCfiExpression)) {
      return startCfiExpression.toString();
    }

    return startCfiExpression.withEndRange(endCfiExpression).toString();
  }

  /** Returns {@code true} if the given CFI can be resolved against this document. */
  public boolean validateCfi(String cfi) {
    try {
      cfiToXPointer(cfi);
      return true;
    } catch (RuntimeException e) {
      return false;
    }
  }

  /** Returns {@code true} if the given XPointer can be converted to a CFI. */
  public boolean validateXPointer(String xpointer) {
    try {
      xPointerToCfi(xpointer, null);
      return true;
    } catch (RuntimeException e) {
      return false;
    }
  }
}
