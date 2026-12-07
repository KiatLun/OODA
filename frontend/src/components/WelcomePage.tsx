import { Box, Divider, Text } from '@chakra-ui/react'
import { useState, useEffect } from 'react'

export const WelcomePage = () => {
  const [data, setData] = useState<string>()
  const [error, setError] = useState(null)
  const API_URL = '/api/dummy-module'

  useEffect(() => {
    fetch(API_URL)
      .then((response) => {
        if (!response.ok) {
          throw new Error('Network response was not ok')
        }
        return response.text()
      })
      .then((data) => {
        setData(data)
      })
      .catch((error) => {
        setError(error.message)
      })
  }, [API_URL])

  return (
    <Box
      display='flex'
      flexDirection='column'
      justifyContent='center'
      alignItems='center'
      height='100%'
    >
      <Text>Hello World</Text>
      <Divider my={4} />
      {error && <Text color='red.500'>Error: {error}</Text>}
      {data ? <Text>Backend Api Response: {data}</Text> : <Text>Loading...</Text>}
    </Box>
  )
}
