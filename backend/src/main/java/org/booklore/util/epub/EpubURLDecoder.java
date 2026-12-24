package org.booklore.util.epub;

import lombok.experimental.UtilityClass;

import java.net.URLDecoder;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;

@UtilityClass
public class EpubURLDecoder {
    public String decode(String value) {
        return decode(value, StandardCharsets.UTF_8);
    }

    public String decode(String value, Charset charset) {
        // Technically, epub specification only refers to `href` as supporting percent-encoding.
        // Unfortunately, the Java URLDecoder.decode method will also do `+` -> space decoding.
        // To work around this, we can replace `+` with the percent-encoded version of a plus.
        return URLDecoder.decode(
                value.replaceAll("\\+", "%2b"),
                charset
        );
    }
}
