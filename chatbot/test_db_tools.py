import unittest

from chatbot.db_tools import _tokenize


class TokenizeTests(unittest.TestCase):
    def test_trailing_t_descriptor_is_stemmed(self):
        tokens = _tokenize("grovt")

        self.assertIn("grovt", tokens)
        self.assertIn("grov", tokens)

    def test_compound_cheese_word_is_split(self):
        tokens = _tokenize("hvitost")

        self.assertIn("hvitost", tokens)
        self.assertIn("hvit", tokens)
        self.assertIn("ost", tokens)


if __name__ == "__main__":
    unittest.main()
